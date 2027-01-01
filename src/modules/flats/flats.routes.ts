import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { pageMetaSchema } from '../../utils/validation';
import * as controller from './flats.controller';
import {
  bulkFlatsResultSchema,
  bulkFlatsSchema,
  flatBodySchema,
  flatQuerySchema,
  flatSchema,
  updateFlatSchema,
} from './flats.validation';

export const flatsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

flatsRouter.get('/flats', requireRole('SOCIETY_ADMIN', 'GUARD'), controller.getFlats);
flatsRouter.post('/flats', admin, validateBody(flatBodySchema), controller.postFlat);
flatsRouter.post('/flats/bulk', admin, validateBody(bulkFlatsSchema), controller.postBulkFlats);
flatsRouter.patch(
  '/flats/:id',
  validateIdParam,
  admin,
  validateBody(updateFlatSchema),
  controller.patchFlat,
);
flatsRouter.delete('/flats/:id', validateIdParam, admin, controller.deleteFlat);

const Flat = registerSchema('Flat', flatSchema);
documentRoute({
  method: 'get',
  path: '/flats',
  summary: 'List flats',
  query: flatQuerySchema,
  meta: pageMetaSchema,
  needsMembership: true,
  response: z.array(Flat),
});
documentRoute({
  method: 'post',
  path: '/flats',
  summary: 'Create a flat',
  body: flatBodySchema,
  status: 201,
  needsMembership: true,
  response: idParams,
});
documentRoute({
  method: 'post',
  path: '/flats/bulk',
  summary: 'Create a range of flats, skipping existing ones',
  body: bulkFlatsSchema,
  status: 201,
  needsMembership: true,
  response: registerSchema('BulkFlatsResult', bulkFlatsResultSchema),
});
documentRoute({
  method: 'patch',
  path: '/flats/{id}',
  summary: 'Edit a flat',
  body: updateFlatSchema,
  needsMembership: true,
  params: idParams,
  response: Flat,
});
documentRoute({
  method: 'delete',
  path: '/flats/{id}',
  summary: 'Delete a flat without residents or requests',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
