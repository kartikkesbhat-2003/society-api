import type { Request, RequestHandler, Response } from 'express';
import { API_PREFIX, CSRF_COOKIE, CSRF_HEADER, DAY } from '../config/constants';
import { env, isProduction } from '../config/env';
import { forbidden } from '../utils/AppError';
import { hmac, randomToken, safeEqual } from '../utils/crypto';

const sign = (value: string) => hmac(value, env.CSRF_SECRET);

export function readCookie(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown>;
  const value = cookies[name];
  return typeof value === 'string' ? value : undefined;
}

export function issueCsrfToken(res: Response): string {
  const value = randomToken();
  const token = `${value}.${sign(value)}`;
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: `${API_PREFIX}/auth`,
    maxAge: DAY,
  });
  return token;
}

/** Origin allowlist plus signed double-submit token, for routes that set or trust cookies. */
export function assertCsrf(req: Request): void {
  const origin = req.get('origin');
  const cookie = readCookie(req, CSRF_COOKIE);
  const header = req.get(CSRF_HEADER);
  const [value = '', signature = ''] = (cookie ?? '').split('.');
  const valid =
    origin !== undefined &&
    env.DASHBOARD_ORIGINS.includes(origin) &&
    cookie !== undefined &&
    header !== undefined &&
    safeEqual(cookie, header) &&
    safeEqual(signature, sign(value));
  if (!valid) throw forbidden('CSRF_FAILED', 'Security check failed. Reload the page.');
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  assertCsrf(req);
  next();
};
