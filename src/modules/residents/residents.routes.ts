import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { pageMetaSchema, pageQuerySchema } from '../../utils/validation';
import { memberSchema } from '../memberships/memberships.validation';
import * as controller from './residents.controller';
import { addResidentSchema, updateResidentSchema } from './residents.validation';

export const residentsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

residentsRouter.get('/residents', admin, controller.getResidents);
residentsRouter.post('/residents', admin, validateBody(addResidentSchema), controller.postResident);
residentsRouter.patch(
  '/residents/:id',
  validateIdParam,
  admin,
  validateBody(updateResidentSchema),
  controller.patchResident,
);
residentsRouter.delete('/residents/:id', validateIdParam, admin, controller.deleteResident);

documentRoute({
  method: 'get',
  path: '/residents',
  summary: 'List residents. Search by name, phone or flat number',
  query: pageQuerySchema,
  meta: pageMetaSchema,
  needsMembership: true,
  response: z.array(memberSchema),
});
documentRoute({
  method: 'post',
  path: '/residents',
  summary: 'Add a resident',
  body: addResidentSchema,
  status: 201,
  needsMembership: true,
  response: idParams,
});
documentRoute({
  method: 'patch',
  path: '/residents/{id}',
  summary: 'Change the resident type',
  body: updateResidentSchema,
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
documentRoute({
  method: 'delete',
  path: '/residents/{id}',
  summary: 'Remove a resident',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
