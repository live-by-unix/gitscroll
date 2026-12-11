import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load .env from repo root (Node >= 20.6)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // .env is optional; env vars may come from the environment
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT || 8787),
  databaseUrl: required('CONNECTION_URL_NEON'),
  githubToken: process.env.GITHUB_SCROLL_KEY || '',
  neonAuthUrl: required('NEON_AUTH_URL'),
  neonJwksUrl: process.env.NEON_JWKS_URL || `${required('NEON_AUTH_URL')}/.well-known/jwks.json`,
  nodeEnv: process.env.NODE_ENV || 'development',
};

export const authOrigin = new URL(config.neonAuthUrl).origin;
