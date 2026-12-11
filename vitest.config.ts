import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      CONNECTION_URL_NEON: 'postgres://localhost:5432/test',
      NEON_AUTH_URL: 'https://auth.test.example/auth',
      NEON_JWKS_URL: 'https://auth.test.example/auth/.well-known/jwks.json',
      GITHUB_SCROLL_KEY: '',
      PORT: '0',
    },
  },
});
