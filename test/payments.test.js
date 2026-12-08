import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { test } from 'node:test';
import { createPaymentsRouter } from '../src/payments.js';

async function withApp(router, run) {
  const app = express();
  app.use(express.json());
  app.use(router);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    await once(server, 'close');
  }
}

function studentRole(...allowedRoles) {
  return (req, res, next) => {
    req.user = { id: 9, role: 'student' };
    if (allowedRoles.length && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    next();
  };
}

function paymentConnection(payment) {
  const writes = [];
  let released = false;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {
      released = true;
    },
    async execute(sql, params) {
      if (sql.includes('FROM payments p') && sql.includes('FOR UPDATE')) {
        return [payment];
      }
      writes.push({ sql, params });
      if (sql.includes("SET status='PAID'")) payment.status = 'PAID';
      if (sql.includes('SET paid_at=COALESCE')) payment.paid_at = '2026-12-08 12:00:00';
      return [{ affectedRows: 1 }];
    }
  };
  return { connection, writes, isReleased: () => released };
}

test('checkout is disabled without a development Xendit key', async () => {
  const router = createPaymentsRouter({
    requireRole: studentRole,
    env: {},
    connectionPool: { getConnection: async () => { throw new Error('must not connect'); } }
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/checkout/4`, { method: 'POST' });
    assert.equal(response.status, 503);
  });
});

test('checkout creates a PHP sandbox invoice and stores its HTTPS URL', async () => {
  const updates = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('FROM rents')) {
        return [{ id: 4, amount: '2200.00', paid_at: null }];
      }
      if (sql.includes('FROM payments')) return [undefined];
      if (sql.includes('INSERT INTO payments')) return [{ insertId: 5 }];
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
  const router = createPaymentsRouter({
    env: { XENDIT_TEST_KEY: 'xnd_development_example', PUBLIC_URL: 'http://localhost:3000' },
    requireRole: studentRole,
    connectionPool: { getConnection: async () => connection },
    query: async (sql, params) => {
      updates.push({ sql, params });
      return { affectedRows: 1 };
    },
    fetcher: async (url, options) => {
      assert.equal(url, 'https://api.xendit.co/v2/invoices');
      const body = JSON.parse(options.body);
      assert.equal(body.amount, 2200);
      assert.equal(body.currency, 'PHP');
      return {
        ok: true,
        async json() {
          return { id: 'invoice-1', invoice_url: 'https://checkout.xendit.co/invoice-1' };
        }
      };
    }
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/checkout/4`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { url: 'https://checkout.xendit.co/invoice-1' });
    assert.match(updates[0].sql, /UPDATE payments SET invoice_id/);
    assert.equal(updates[0].params[0], 'invoice-1');
  });
});

test('webhook rejects invalid callback tokens before accessing payment data', async () => {
  const router = createPaymentsRouter({
    env: { XENDIT_CALLBACK_TOKEN: 'expected-token' },
    connectionPool: { getConnection: async () => { throw new Error('must not connect'); } }
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-callback-token': 'wrong-token' },
      body: JSON.stringify({})
    });
    assert.equal(response.status, 401);
  });
});

test('webhook rejects amount or currency mismatches without updating the rent', async () => {
  const mock = paymentConnection({
    id: 5,
    rent_id: 4,
    invoice_id: 'invoice-1',
    status: 'PENDING',
    amount: '2200.00',
    paid_at: null
  });
  const router = createPaymentsRouter({
    env: { XENDIT_CALLBACK_TOKEN: 'expected-token' },
    connectionPool: { getConnection: async () => mock.connection }
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-callback-token': 'expected-token' },
      body: JSON.stringify({
        external_id: 'external-1',
        id: 'invoice-1',
        status: 'PAID',
        paid_amount: 2200,
        currency: 'USD'
      })
    });
    assert.equal(response.status, 400);
    assert.equal(mock.writes.length, 0);
    assert.equal(mock.isReleased(), true);
  });
});

test('valid paid callback updates rent once and accepts duplicate callbacks', async () => {
  const mock = paymentConnection({
    id: 5,
    rent_id: 4,
    invoice_id: 'invoice-1',
    status: 'PENDING',
    amount: '2200.00',
    paid_at: null
  });
  const router = createPaymentsRouter({
    env: { XENDIT_CALLBACK_TOKEN: 'expected-token' },
    connectionPool: { getConnection: async () => mock.connection }
  });

  await withApp(router, async (baseUrl) => {
    const callback = () => fetch(`${baseUrl}/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-callback-token': 'expected-token' },
        body: JSON.stringify({
        external_id: 'external-1',
        id: 'invoice-1',
        status: 'PAID',
        paid_amount: '2200.00',
        currency: 'PHP'
      })
    });

    const response = await callback();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { received: true });
    const duplicate = await callback();
    assert.equal(duplicate.status, 200);
    assert.deepEqual(await duplicate.json(), { received: true });
    assert.equal(mock.writes.length, 2);
    assert.match(mock.writes[0].sql, /status='PAID'/);
    assert.match(mock.writes[1].sql, /COALESCE\(paid_at, NOW\(\)\)/);
  });
});
