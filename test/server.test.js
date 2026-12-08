import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/server.js';
import { pool } from '../src/db.js';

test('server serves the public shell and exposes the integrated account and rent APIs', async t => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const home = await fetch(origin);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /aria-label="Main navigation"/);
  assert.match(home.headers.get('content-security-policy'), /https:\/\/unpkg.com/);
  assert.equal((await fetch(origin + '/style.css')).status, 200);
  assert.equal((await fetch(origin + '/app.js')).status, 200);
  assert.equal(await (await fetch(origin + '/api/auth/me')).text(), 'null');
  assert.equal((await fetch(origin + '/api/auth/login', { method: 'POST' })).status, 400);
  assert.equal((await fetch(origin + '/api/rents')).status, 401);
  assert.equal((await fetch(origin + '/api/listings', { method: 'POST' })).status, 401);
  assert.equal((await fetch(origin + '/api/unknown')).status, 404);
});
