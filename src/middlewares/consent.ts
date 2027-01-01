import type { RequestHandler } from 'express';
import { hasAcceptedCurrentPolicy } from '../modules/consents/consents.service';
import { forbidden } from '../utils/AppError';
import { getAuth } from './authenticate';

export const requireConsent: RequestHandler = async (req, _res, next) => {
  if (!(await hasAcceptedCurrentPolicy(getAuth(req).userId))) {
    throw forbidden('CONSENT_REQUIRED', 'Please accept the privacy policy first.');
  }
  next();
};
