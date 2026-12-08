import express from 'express';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { q } from './db.js';
import { fail, text } from './validation.js';

const hash = (token) => createHash('sha256').update(token).digest('hex');
export const auth = express.Router();

export async function identity(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (token) {
    req.token = hash(token);
    [req.user] = await q(
      'SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>NOW()',
      [req.token]
    );
  }
  next();
}

export const role = (...roles) => (req, res, next) => {
  if (!req.user) fail('Sign in required', 401);
  if (roles.length && !roles.includes(req.user.role)) fail('Access denied', 403);
  next();
};

auth.post('/register', async (req, res) => {
  const { name, email, password, role: accountRole } = req.body || {};
  if (!['student', 'landlord'].includes(accountRole)) fail('Invalid account type');
  const normalizedEmail = text(email, 190).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) fail('Invalid email');
  if (typeof password !== 'string' || Buffer.byteLength(password) < 8 || Buffer.byteLength(password) > 72) {
    fail('Password must be 8 to 72 bytes');
  }

  await q(
    'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
    [text(name, 100), normalizedEmail, await bcrypt.hash(password, 12), accountRole]
  );
  res.status(201).json({ message: 'Account created' });
});

auth.post('/login', async (req, res) => {
  const email = text(req.body?.email, 190).toLowerCase();
  const [user] = await q('SELECT * FROM users WHERE email=?', [email]);
  if (
    !user
    || typeof req.body?.password !== 'string'
    || !await bcrypt.compare(req.body.password, user.password)
  ) {
    fail('Invalid credentials', 401);
  }

  const token = randomBytes(32).toString('hex');
  await q(
    'INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 12 HOUR))',
    [hash(token), user.id]
  );
  res.json({ token });
});

auth.get('/me', (req, res) => res.json(req.user || null));

auth.post('/logout', role(), async (req, res) => {
  await q('DELETE FROM sessions WHERE token=?', [req.token]);
  res.json({ message: 'Signed out' });
});
