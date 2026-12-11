import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

export const authClient = createAuthClient(import.meta.env.VITE_NEON_AUTH_URL, {
  adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: 'include' } }),
});

export const { useSession, signIn, signUp, signOut, getSession } = authClient;

let tokenCache: { token: string | null; fetchedAt: number } | null = null;
const TOKEN_TTL = 60_000;

/** Returns the Neon Auth JWT for API calls, or null when signed out. */
export async function getAuthToken(): Promise<string | null> {
  if (tokenCache && Date.now() - tokenCache.fetchedAt < TOKEN_TTL) {
    return tokenCache.token;
  }
  try {
    const { data } = await getSession();
    const token = (data?.session as { token?: string } | undefined)?.token ?? null;
    tokenCache = { token, fetchedAt: Date.now() };
    return token;
  } catch {
    tokenCache = { token: null, fetchedAt: Date.now() };
    return null;
  }
}

export function clearTokenCache() {
  tokenCache = null;
}
