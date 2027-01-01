import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './towers.controller';
import { towerBodySchema, towerSchema } from './towers.validation';

export const towersRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

towersRouter.get('/towers', requireRole('SOCIETY_ADMIN', 'GUARD'), controller.getTowers);
towersRouter.post('/towers', admin, validateBody(towerBodySchema), controller.postTower);
towersRouter.patch(
  '/towers/:id',
  validateIdParam,
  admin,
  validateBody(towerBodySchema),
  controller.patchTower,
);
towersRouter.delete('/towers/:id', validateIdParam, admin, controller.deleteTower);

const Tower = registerSchema('Tower', towerSchema);
documentRoute({
  method: 'get',
  path: '/towers',
  summary: 'List towers',
  needsMembership: true,
  response: z.array(Tower),
});
documentRoute({
  method: 'post',
  path: '/towers',
  summary: 'Create a tower',
  body: towerBodySchema,
  status: 201,
  needsMembership: true,
  response: Tower,
});
documentRoute({
  method: 'patch',
  path: '/towers/{id}',
  summary: 'Rename a tower',
  body: towerBodySchema,
  needsMembership: true,
  params: idParams,
  response: Tower,
});
documentRoute({
  method: 'delete',
  path: '/towers/{id}',
  summary: 'Delete a tower without flats',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
