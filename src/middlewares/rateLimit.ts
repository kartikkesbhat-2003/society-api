import type { RequestHandler } from 'express';
import { tooManyRequests } from '../utils/AppError';
import { hmac } from '../utils/crypto';
import { hitRateLimit } from '../utils/rateLimitStore';

/** Limits requests per IP address. Addresses are stored hashed. */
export function rateLimitByIp(name: string, limit: number, windowMs: number): RequestHandler {
  return async (req, _res, next) => {
    const { count, retryAfterSeconds } = await hitRateLimit(
      `${name}:ip:${hmac(req.ip ?? 'unknown')}`,
      windowMs,
    );
    if (count > limit) throw tooManyRequests(retryAfterSeconds);
    next();
  };
}
