/**
 * Cloudflare Pages Functions environment bindings.
 * Initialized once per isolate from the first request's `env` —
 * bindings are constant for a deployment, so caching is safe.
 */
export interface FunctionsEnv {
  CONNECTION_URL_NEON: string;
  NEON_AUTH_URL: string;
  NEON_JWKS_URL?: string;
  GITHUB_SCROLL_KEY?: string;
}

let current: FunctionsEnv | null = null;

export function initEnv(env: FunctionsEnv): void {
  current = env;
}

export function fenv(): FunctionsEnv {
  if (!current) throw new Error('Functions env not initialized');
  return current;
}
