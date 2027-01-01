import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ACCESS_TOKEN_TTL_MS } from '../../config/constants';
import { env } from '../../config/env';
import { unauthorized } from '../../utils/AppError';

const ISSUER = 'society-api';
const claimsSchema = z.object({ sub: z.string(), sid: z.string(), exp: z.number() });

/** Holds identity only. Role and society are always read from the database. */
export function signAccessToken(userId: string, sessionId: string) {
  const accessToken = jwt.sign({ sid: sessionId }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    issuer: ISSUER,
    expiresIn: ACCESS_TOKEN_TTL_MS / 1000,
  });
  const accessTokenExpiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS).toISOString();
  return { accessToken, accessTokenExpiresAt };
}

export function verifyAccessToken(token: string) {
  try {
    const claims = claimsSchema.parse(
      jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'], issuer: ISSUER }),
    );
    return { userId: claims.sub, sessionId: claims.sid, expiresAt: claims.exp * 1000 };
  } catch {
    throw unauthorized('ACCESS_TOKEN_INVALID', 'Your session needs to be refreshed.');
  }
}
