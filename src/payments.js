import express from 'express';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pool, q } from './db.js';
import { role } from './auth.js';
import { amountCents, fail, integer } from './validation.js';

function validCallbackToken(expected, actual) {
  const expectedBuffer = Buffer.from(expected || '');
  const actualBuffer = Buffer.from(actual || '');
  return expectedBuffer.length > 0
    && expectedBuffer.length === actualBuffer.length
    && timingSafeEqual(expectedBuffer, actualBuffer);
}

function isProviderSuccess(response) {
  return response?.ok === true;
}

export function createPaymentsRouter({
  query = q,
  connectionPool = pool,
  requireRole = role,
  fetcher = fetch,
  env = process.env
} = {}) {
  const router = express.Router();

  router.post('/checkout/:id', requireRole('student'), async (req, res) => {
    const key = env.XENDIT_TEST_KEY;
    if (!key || !key.startsWith('xnd_development_')) {
      fail('Configure an Xendit test key', 503);
    }

    const rentId = integer(req.params.id);
    const connection = await connectionPool.getConnection();
    let payment;
    try {
      await connection.beginTransaction();
      const [rentRow] = await connection.execute(
        'SELECT id, amount, paid_at FROM rents WHERE id=? AND student_id=? FOR UPDATE',
        [rentId, req.user.id]
      );
      if (!rentRow) fail('Rent not found', 404);
      if (rentRow.paid_at) fail('Already paid', 409);

      const [existing] = await connection.execute(
        `SELECT id, external_id, checkout_url, status
         FROM payments WHERE rent_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [rentId]
      );
      if (existing?.status === 'PENDING') {
        if (existing.checkout_url) {
          await connection.commit();
          return res.json({ url: existing.checkout_url });
        }
        fail('Checkout pending; ask an administrator to reconcile it', 409);
      }

      const externalId = randomUUID();
      const [inserted] = await connection.execute(
        'INSERT INTO payments (rent_id, external_id, status) VALUES (?, ?, ?)',
        [rentRow.id, externalId, 'PENDING']
      );
      payment = { id: inserted.insertId, externalId, amount: rentRow.amount };
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    let response;
    try {
      response = await fetcher('https://api.xendit.co/v2/invoices', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          external_id: payment.externalId,
          amount: Number(payment.amount),
          currency: 'PHP',
          description: `Test rent ${rentId}`,
          success_redirect_url: env.PUBLIC_URL
        }),
        signal: AbortSignal.timeout(10000)
      });
    } catch {
      fail('Payment provider did not respond; reconcile the pending checkout', 503);
    }

    if (!isProviderSuccess(response)) {
      fail('Payment provider rejected the checkout; reconcile the pending checkout', 503);
    }

    const invoice = await response.json();
    if (
      typeof invoice?.id !== 'string'
      || !invoice.id
      || typeof invoice?.invoice_url !== 'string'
      || !invoice.invoice_url.startsWith('https://')
    ) {
      fail('Invalid payment provider response; reconcile the pending checkout', 502);
    }

    await query(
      'UPDATE payments SET invoice_id=?, checkout_url=? WHERE id=? AND status=?',
      [invoice.id, invoice.invoice_url, payment.id, 'PENDING']
    );
    res.json({ url: invoice.invoice_url });
  });

  router.post('/webhook', async (req, res) => {
    if (!validCallbackToken(env.XENDIT_CALLBACK_TOKEN, req.get('x-callback-token'))) {
      fail('Invalid callback', 401);
    }

    const data = req.body;
    if (!data || !['PAID', 'EXPIRED'].includes(data.status)) {
      fail('Unsupported payment status', 400);
    }

    const connection = await connectionPool.getConnection();
    try {
      await connection.beginTransaction();
      const [payment] = await connection.execute(
        `SELECT p.id, p.rent_id, p.invoice_id, p.status, r.amount, r.paid_at
         FROM payments p
         JOIN rents r ON r.id=p.rent_id
         WHERE p.external_id=?
         FOR UPDATE`,
        [typeof data.external_id === 'string' ? data.external_id : '']
      );
      if (!payment || !payment.invoice_id || payment.invoice_id !== data.id) {
        fail('Payment not found or invoice mismatch', 400);
      }

      if (data.status === 'PAID') {
        if (
          data.currency !== 'PHP'
          || amountCents(data.paid_amount) !== amountCents(payment.amount)
        ) {
          fail('Payment amount or currency mismatch', 400);
        }
        if (payment.status !== 'PAID') {
          await connection.execute(
            "UPDATE payments SET status='PAID' WHERE id=?",
            [payment.id]
          );
          await connection.execute(
            'UPDATE rents SET paid_at=COALESCE(paid_at, NOW()) WHERE id=?',
            [payment.rent_id]
          );
        }
      } else if (payment.status === 'PENDING') {
        await connection.execute(
          "UPDATE payments SET status='EXPIRED' WHERE id=?",
          [payment.id]
        );
      }

      await connection.commit();
      res.json({ received: true });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  return router;
}

export const payments = createPaymentsRouter();
