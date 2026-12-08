import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { test } from 'node:test';
import { createRentRouter } from '../src/rent.js';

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

function landlordRole(...allowedRoles) {
  return (req, res, next) => {
    req.user = { id: 7, role: 'landlord' };
    if (allowedRoles.length && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    next();
  };
}

test('landlord rent assignment scopes the inquiry to that landlord', async () => {
  let captured;
  const router = createRentRouter({
    requireRole: landlordRole,
    query: async (sql, params) => {
      captured = { sql, params };
      return { affectedRows: 1, insertId: 31 };
    }
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/rents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inquiry_id: '12', due: '2026-12-15', amount: '2200' })
    });

    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { id: 31 });
    assert.match(captured.sql, /l\.landlord_id=\?/);
    assert.deepEqual(captured.params, ['2026-12-15', '2200.00', 12, 7]);
  });
});

test('rent assignment rejects an inquiry that is not owned by the landlord', async () => {
  const router = createRentRouter({
    requireRole: landlordRole,
    query: async () => ({ affectedRows: 0 })
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/rents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inquiry_id: 12, due: '2026-12-15', amount: '2200' })
    });
    assert.equal(response.status, 404);
  });
});

test('rent listing is scoped to the signed-in user and returns status values', async () => {
  let captured;
  const rows = [{ id: 1, status: 'Overdue' }, { id: 2, status: 'Paid' }];
  const router = createRentRouter({
    requireRole: landlordRole,
    query: async (sql, params) => {
      captured = { sql, params };
      return rows;
    }
  });

  await withApp(router, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/rents`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), rows);
    assert.match(captured.sql, /r\.paid_at IS NOT NULL THEN 'Paid'/);
    assert.match(captured.sql, /r\.due < CURDATE\(\) THEN 'Overdue'/);
    assert.deepEqual(captured.params, [7]);
  });
});
