import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { rent } from './rent.js';
import { payments } from './payments.js';
import { listings } from './listings.js';
import { q } from './db.js';

export const app = express();
app.use(helmet({ contentSecurityPolicy: { directives: {
  scriptSrc: ["'self'", 'https://unpkg.com'],
  styleSrc: ["'self'", 'https://unpkg.com', "'unsafe-inline'"],
  imgSrc: ["'self'", 'data:', 'https://*.tile.openstreetmap.org', 'https://unpkg.com'],
} } }));
app.use(express.json({ limit: '32kb' }));
app.use('/api/auth', rateLimit({ windowMs: 60000, limit: 30 }));

// Mount the real session module when Collaborator 2 supplies it. Until then,
// visitors can browse while all listing mutations remain protected.
if (existsSync(new URL('./auth.js', import.meta.url))) {
  const { auth, identity } = await import('./auth.js');
  app.use('/api', identity);
  app.use('/api/auth', auth);
} else {
  app.get('/api/auth/me', (req, res) => res.json(null));
  app.use('/api/auth', (req, res) => res.status(503).json({
    error: 'Account features will be available after the authentication module is integrated.',
  }));
}
app.use('/api/listings', listings);
app.use('/api', rent);
app.use('/api/payments', payments);
app.get('/api/health', async (req, res) => {
  await q('SELECT 1');
  res.json({ ok: true });
});
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found' }));
app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
app.use((err, req, res, next) => {
  const status = err.code === 'ER_DUP_ENTRY' ? 409 : err.status || 500;
  if (status >= 500) console.error(err.message);
  res.status(status).json({ error: status >= 500 ? 'Server error' :
    err.code === 'ER_DUP_ENTRY' ? 'Record already exists' : err.message });
});

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  app.listen(process.env.PORT || 3000, () => console.log('Balay server started'));
}
