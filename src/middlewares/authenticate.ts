import type { Request, RequestHandler } from 'express';
import { authenticateAccessToken } from '../modules/auth/auth.service';
import type { AuthContext } from '../modules/auth/auth.types';
import { unauthorized } from '../utils/AppError';

const contexts = new WeakMap<object, AuthContext>();

export const authenticate: RequestHandler = async (req, _res, next) => {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized();
  contexts.set(req, await authenticateAccessToken(token));
  next();
};

export function getAuth(req: Pick<Request, 'app'>): AuthContext {
  const context = contexts.get(req);
  if (!context) throw unauthorized();
  return context;
}
