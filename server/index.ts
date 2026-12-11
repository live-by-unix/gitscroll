import express from 'express';
import { api } from './api.js';
import { config } from './config.js';
import { runMigrations } from './migrate.js';
import { pool } from './db.js';

const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// Basic security headers + CORS for the dev origin
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const origin = req.headers.origin;
  if (origin && (origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Anon-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// Simple per-IP rate limit for API routes
const buckets = new Map<string, { count: number; reset: number }>();
app.use('/api', (req, res, next) => {
  const ip = req.ip ?? 'unknown';
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || b.reset < now) {
    b = { count: 0, reset: now + 60_000 };
    buckets.set(ip, b);
  }
  b.count++;
  if (b.count > 600) {
    res.status(429).json({ error: 'Rate limit exceeded' });
    return;
  }
  next();
});

app.use('/api', api);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Serve built frontend in production
if (process.env.NODE_ENV === 'production') {
  const { default: path } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  app.use(express.static(path.join(root, 'dist')));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(root, 'dist', 'index.html'));
  });
}

async function main() {
  const applied = await runMigrations();
  if (applied.length) console.log(`[migrate] applied: ${applied.join(', ')}`);
  app.listen(config.port, () => {
    console.log(`[gitscroll-api] listening on http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error('Failed to start:', err);
  pool.end().finally(() => process.exit(1));
});
