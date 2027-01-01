import { Router } from 'express';
import { z } from 'zod';
import { MINUTE } from '../../config/constants';
import { documentRoute, registerSchema } from '../../config/openapi';
import { authenticate } from '../../middlewares/authenticate';
import { requireConsent } from '../../middlewares/consent';
import { requireRole } from '../../middlewares/membership';
import { rateLimitByIp } from '../../middlewares/rateLimit';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './societies.controller';
import {
  flatOptionSchema,
  societyLookupSchema,
  societyWithCountsSchema,
  updateSocietySchema,
} from './societies.validation';

export const societiesRouter = Router();

const limitLookups = rateLimitByIp('society-lookup', 120, 15 * MINUTE);

societiesRouter.get(
  '/societies/lookup/:code',
  limitLookups,
  authenticate,
  requireConsent,
  controller.getLookup,
);
societiesRouter.get(
  '/societies/lookup/:code/towers/:id/flats',
  limitLookups,
  validateIdParam,
  authenticate,
  requireConsent,
  controller.getLookupFlats,
);
societiesRouter.get('/society', requireRole('SOCIETY_ADMIN'), controller.getSociety);
societiesRouter.patch(
  '/society',
  requireRole('SOCIETY_ADMIN'),
  validateBody(updateSocietySchema),
  controller.patchSociety,
);

const Society = registerSchema('Society', societyWithCountsSchema);
documentRoute({
  method: 'get',
  path: '/societies/lookup/{code}',
  summary: 'Find a society to join by its code',
  params: z.object({ code: z.string() }),
  response: registerSchema('SocietyLookup', societyLookupSchema),
});
documentRoute({
  method: 'get',
  path: '/societies/lookup/{code}/towers/{id}/flats',
  summary: 'List the flats of a tower when joining',
  params: z.object({ code: z.string(), id: z.string() }),
  response: z.array(registerSchema('FlatOption', flatOptionSchema)),
});
documentRoute({
  method: 'get',
  path: '/society',
  summary: 'Get the current society',
  needsMembership: true,
  response: Society,
});
documentRoute({
  method: 'patch',
  path: '/society',
  summary: 'Update the current society',
  needsMembership: true,
  body: updateSocietySchema,
  response: Society,
});
