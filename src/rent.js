import express from 'express';
import { q } from './db.js';
import { role } from './auth.js';
import { date, fail, integer, money, text } from './validation.js';

export function createRentRouter({ query = q, requireRole = role } = {}) {
  const router = express.Router();

  router.get('/inquiries', requireRole(), async (req, res) => {
    const ownerColumn = req.user.role === 'student' ? 'i.student_id' : 'l.landlord_id';
    const rows = await query(
      `SELECT i.*, l.name, u.name AS student
       FROM inquiries i
       JOIN listings l ON l.id=i.listing_id
       JOIN users u ON u.id=i.student_id
       WHERE ${ownerColumn}=?
       ORDER BY i.id DESC`,
      [req.user.id]
    );
    res.json(rows);
  });

  router.post('/rents', requireRole('landlord'), async (req, res) => {
    const due = date(req.body?.due);
    const amount = money(req.body?.amount);
    const inquiryId = integer(req.body?.inquiry_id);
    const result = await query(
      `INSERT INTO rents (listing_id, student_id, due, amount)
       SELECT i.listing_id, i.student_id, ?, ?
       FROM inquiries i
       JOIN listings l ON l.id=i.listing_id
       WHERE i.id=? AND l.landlord_id=?`,
      [due, amount, inquiryId, req.user.id]
    );
    if (!result.affectedRows) fail('Inquiry not found', 404);
    res.status(201).json({ id: result.insertId });
  });

  router.get('/rents', requireRole(), async (req, res) => {
    const ownerColumn = req.user.role === 'student' ? 'r.student_id' : 'l.landlord_id';
    const rows = await query(
      `SELECT r.*, l.name, u.name AS student,
         CASE
           WHEN r.paid_at IS NOT NULL THEN 'Paid'
           WHEN r.due < CURDATE() THEN 'Overdue'
           ELSE 'Upcoming'
         END AS status
       FROM rents r
       JOIN listings l ON l.id=r.listing_id
       JOIN users u ON u.id=r.student_id
       WHERE ${ownerColumn}=?
       ORDER BY r.due, r.id`,
      [req.user.id]
    );
    res.json(rows);
  });

  router.post('/inquiries', requireRole('student'), async (req, res) => {
    const result = await query(
      `INSERT INTO inquiries (listing_id, student_id, message)
       SELECT id, ?, ? FROM listings WHERE id=? AND archived=0`,
      [req.user.id, text(req.body?.message, 2000), integer(req.body?.listing_id)]
    );
    if (!result.affectedRows) fail('Listing not found', 404);
    res.status(201).json({ id: result.insertId });
  });

  router.put('/inquiries/:id', requireRole('landlord'), async (req, res) => {
    const result = await query(
      `UPDATE inquiries i
       JOIN listings l ON l.id=i.listing_id
       SET i.reply=?
       WHERE i.id=? AND l.landlord_id=?`,
      [text(req.body?.reply, 2000), integer(req.params.id), req.user.id]
    );
    if (!result.affectedRows) fail('Inquiry not found', 404);
    res.json({ message: 'Reply saved' });
  });

  return router;
}

export const rent = createRentRouter();
