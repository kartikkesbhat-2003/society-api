import type { Request, RequestHandler } from 'express';
import { resolveMembershipContext } from '../modules/memberships/memberships.service';
import type {
  FlatContext,
  MembershipContext,
  Role,
} from '../modules/memberships/memberships.types';
import { forbidden } from '../utils/AppError';
import { authenticate, getAuth } from './authenticate';
import { requireConsent } from './consent';

export const MEMBERSHIP_HEADER = 'x-membership-id';
const contexts = new WeakMap<object, MembershipContext>();

/**
 * Loads the membership named in the header and checks it on the server. The society, role and flat
 * used by every later step come from here, never from the request.
 */
export function requireRole(...roles: Role[]): RequestHandler[] {
  const loadContext: RequestHandler = async (req, _res, next) => {
    const context = await resolveMembershipContext(
      getAuth(req).userId,
      req.get(MEMBERSHIP_HEADER) ?? '',
    );
    if (!roles.includes(context.role)) throw forbidden();
    contexts.set(req, context);
    next();
  };
  return [authenticate, requireConsent, loadContext];
}

export function getContext(req: Pick<Request, 'app'>): MembershipContext {
  const context = contexts.get(req);
  if (!context) throw forbidden();
  return context;
}

/** For resident routes, where a flat is always present. */
export function getFlatContext(req: Pick<Request, 'app'>): FlatContext {
  const context = getContext(req);
  if (!context.flatId) throw forbidden();
  return { ...context, flatId: context.flatId };
}
