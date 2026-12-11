import { fenv } from './env.js';

/**
 * Runtime config for Pages Functions. Values are read lazily from the
 * request-scoped env bindings (see env.ts).
 */
export const config = {
  get databaseUrl(): string {
    return fenv().CONNECTION_URL_NEON;
  },
  get githubToken(): string {
    return fenv().GITHUB_SCROLL_KEY ?? '';
  },
  get neonAuthUrl(): string {
    return fenv().NEON_AUTH_URL;
  },
  get neonJwksUrl(): string {
    return fenv().NEON_JWKS_URL || `${fenv().NEON_AUTH_URL}/.well-known/jwks.json`;
  },
  nodeEnv: 'production' as const,
};

export function authOrigin(): string {
  return new URL(config.neonAuthUrl).origin;
}
