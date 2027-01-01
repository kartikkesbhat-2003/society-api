import express, { Router } from 'express';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './imports.controller';
import { csvBodySchema, importJobSchema } from './imports.validation';

export const importsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

importsRouter.post(
  '/residents/imports',
  admin,
  express.text({ type: 'text/csv', limit: '1mb' }),
  validateBody(csvBodySchema),
  controller.postImport,
);
importsRouter.get('/residents/imports/:id', validateIdParam, admin, controller.getImport);

const ImportJob = registerSchema('ImportJob', importJobSchema);
documentRoute({
  method: 'post',
  path: '/residents/imports',
  summary: 'Import residents from CSV in the background',
  body: csvBodySchema,
  bodyType: 'text/csv',
  status: 202,
  needsMembership: true,
  response: ImportJob,
});
documentRoute({
  method: 'get',
  path: '/residents/imports/{id}',
  summary: 'Get import progress and row errors',
  needsMembership: true,
  params: idParams,
  response: ImportJob,
});
