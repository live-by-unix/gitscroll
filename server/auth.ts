import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { Request, Response, NextFunction } from 'express';
import { config, authOrigin } from './config.js';

const JWKS = createRemoteJWKSet(new URL(config.neonJwksUrl));

export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function verifyToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify<JWTPayload & { email?: string; name?: string }>(token, JWKS, {
      algorithms: ['EdDSA'],
      issuer: authOrigin,
      audience: authOrigin,
    });
    if (!payload.sub) return null;
    return { id: payload.sub, email: payload.email, name: payload.name };
  } catch {
    return null;
  }
}

/** Optional auth: attaches req.user when a valid Bearer token is present. */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const user = await verifyToken(header.slice(7));
    if (user) req.user = user;
  }
  next();
}

/** Required auth: 401 when missing/invalid. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const user = await verifyToken(header.slice(7));
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  req.user = user;
  next();
}
