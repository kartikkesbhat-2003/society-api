import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requirePlatformAdmin } from '../../middlewares/platformAdmin';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { objectIdSchema, pageMetaSchema, pageQuerySchema } from '../../utils/validation';
import { addPersonSchema } from '../guards/guards.validation';
import {
  createSocietySchema,
  societyWithCountsSchema,
  updateSocietySchema,
} from '../societies/societies.validation';
import * as controller from './platform.controller';
import {
  auditEntrySchema,
  auditQuerySchema,
  societyDetailSchema,
  usageSchema,
} from './platform.validation';

export const platformRouter = Router();
platformRouter.use('/platform', requirePlatformAdmin);
platformRouter.param('membershipId', (_req, _res, next, value) => {
  objectIdSchema.parse(value);
  next();
});

platformRouter.get('/platform/societies', controller.getSocieties);
platformRouter.post(
  '/platform/societies',
  validateBody(createSocietySchema),
  controller.postSociety,
);
platformRouter.get('/platform/societies/:id', validateIdParam, controller.getSociety);
platformRouter.patch(
  '/platform/societies/:id',
  validateIdParam,
  validateBody(updateSocietySchema),
  controller.patchSociety,
);
platformRouter.post(
  '/platform/societies/:id/activate',
  validateIdParam,
  controller.activateSociety,
);
platformRouter.post(
  '/platform/societies/:id/deactivate',
  validateIdParam,
  controller.deactivateSociety,
);
platformRouter.post(
  '/platform/societies/:id/admins',
  validateIdParam,
  validateBody(addPersonSchema),
  controller.postAdmin,
);
platformRouter.delete(
  '/platform/societies/:id/admins/:membershipId',
  validateIdParam,
  controller.deleteAdmin,
);
platformRouter.get('/platform/usage', controller.getUsage);
platformRouter.get('/platform/audit-logs', controller.getAuditLogs);

const SocietyDetail = registerSchema('SocietyDetail', societyDetailSchema);
documentRoute({
  method: 'get',
  path: '/platform/societies',
  summary: 'List societies with usage counts',
  query: pageQuerySchema,
  meta: pageMetaSchema,
  response: z.array(societyWithCountsSchema),
});
documentRoute({
  method: 'post',
  path: '/platform/societies',
  summary: 'Create a society',
  body: createSocietySchema,
  status: 201,
  response: SocietyDetail,
});
documentRoute({
  method: 'get',
  path: '/platform/societies/{id}',
  summary: 'Get a society and its admins',
  params: idParams,
  response: SocietyDetail,
});
documentRoute({
  method: 'patch',
  path: '/platform/societies/{id}',
  summary: 'Edit a society',
  body: updateSocietySchema,
  params: idParams,
  response: SocietyDetail,
});
documentRoute({
  method: 'post',
  path: '/platform/societies/{id}/activate',
  summary: 'Activate a society',
  params: idParams,
  response: SocietyDetail,
});
documentRoute({
  method: 'post',
  path: '/platform/societies/{id}/deactivate',
  summary: 'Block access to a society without deleting data',
  params: idParams,
  response: SocietyDetail,
});
documentRoute({
  method: 'post',
  path: '/platform/societies/{id}/admins',
  summary: 'Assign a society admin',
  body: addPersonSchema,
  status: 201,
  params: idParams,
  response: idParams,
});
documentRoute({
  method: 'delete',
  path: '/platform/societies/{id}/admins/{membershipId}',
  summary: 'Remove a society admin',
  params: idParams.extend({ membershipId: z.string() }),
  response: z.null(),
});
documentRoute({
  method: 'get',
  path: '/platform/usage',
  summary: 'Get platform totals',
  response: registerSchema('Usage', usageSchema),
});
documentRoute({
  method: 'get',
  path: '/platform/audit-logs',
  summary: 'List audit entries, newest first',
  query: auditQuerySchema,
  meta: z.object({ nextCursor: z.string().nullable() }),
  response: z.array(registerSchema('AuditEntry', auditEntrySchema)),
});
