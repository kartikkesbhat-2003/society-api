import type { RequestHandler } from 'express';
import { forbidden } from '../utils/AppError';
import { authenticate, getAuth } from './authenticate';
import { requireConsent } from './consent';

const checkPlatformAdmin: RequestHandler = (req, _res, next) => {
  if (!getAuth(req).isPlatformAdmin) throw forbidden();
  next();
};

export const requirePlatformAdmin = [authenticate, checkPlatformAdmin, requireConsent];
