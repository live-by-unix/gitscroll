import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { config, authOrigin } from './config.js';

let JWKS: ReturnType<typeof createRemoteJWKSet> | null = null;

function jwks() {
  if (!JWKS) JWKS = createRemoteJWKSet(new URL(config.neonJwksUrl));
  return JWKS;
}

export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
}

export async function verifyToken(token: string): Promise<AuthUser | null> {
  try {
    const issuer = authOrigin();
    const { payload } = await jwtVerify<JWTPayload & { email?: string; name?: string }>(
      token,
      jwks(),
      { algorithms: ['EdDSA'], issuer, audience: issuer },
    );
    if (!payload.sub) return null;
    return { id: payload.sub, email: payload.email, name: payload.name };
  } catch {
    return null;
  }
}
