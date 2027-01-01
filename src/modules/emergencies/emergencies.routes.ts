import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema } from '../../utils/validation';
import * as controller from './emergencies.controller';
import { alertQuerySchema, alertSchema, raiseAlertSchema } from './emergencies.validation';

export const emergenciesRouter = Router();
const responder = requireRole('GUARD', 'SOCIETY_ADMIN');

emergenciesRouter.post(
  '/emergency-alerts',
  requireRole('RESIDENT', 'GUARD'),
  validateBody(raiseAlertSchema),
  controller.postAlert,
);
emergenciesRouter.get(
  '/emergency-alerts',
  requireRole('RESIDENT', 'GUARD', 'SOCIETY_ADMIN'),
  controller.getAlerts,
);
emergenciesRouter.post(
  '/emergency-alerts/:id/acknowledge',
  validateIdParam,
  responder,
  controller.postResponse('acknowledge'),
);
emergenciesRouter.post(
  '/emergency-alerts/:id/resolve',
  validateIdParam,
  responder,
  controller.postResponse('resolve'),
);

const EmergencyAlert = registerSchema('EmergencyAlert', alertSchema);
documentRoute({
  method: 'post',
  path: '/emergency-alerts',
  summary: 'Alert the guards and admins of my society',
  body: raiseAlertSchema,
  status: 201,
  needsMembership: true,
  response: EmergencyAlert,
});
documentRoute({
  method: 'get',
  path: '/emergency-alerts',
  summary: 'List alerts. Residents see only those of their flat',
  query: alertQuerySchema,
  meta: cursorMetaSchema,
  needsMembership: true,
  response: z.array(EmergencyAlert),
});
documentRoute({
  method: 'post',
  path: '/emergency-alerts/{id}/acknowledge',
  summary: 'Say that I am responding',
  params: idParams,
  needsMembership: true,
  response: EmergencyAlert,
});
documentRoute({
  method: 'post',
  path: '/emergency-alerts/{id}/resolve',
  summary: 'Close an alert',
  params: idParams,
  needsMembership: true,
  response: EmergencyAlert,
});
