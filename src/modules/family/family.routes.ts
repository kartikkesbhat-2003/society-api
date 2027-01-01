import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { addPersonSchema } from '../guards/guards.validation';
import { memberSchema } from '../memberships/memberships.validation';
import * as controller from './family.controller';

export const familyRouter = Router();
const resident = requireRole('RESIDENT');

familyRouter.get('/family-members', resident, controller.getFamily);
familyRouter.post(
  '/family-members',
  resident,
  validateBody(addPersonSchema),
  controller.postFamilyMember,
);
familyRouter.delete(
  '/family-members/:id',
  validateIdParam,
  resident,
  controller.deleteFamilyMember,
);

documentRoute({
  method: 'get',
  path: '/family-members',
  summary: 'List everyone in my flat',
  needsMembership: true,
  response: z.array(memberSchema),
});
documentRoute({
  method: 'post',
  path: '/family-members',
  summary: 'Add a family member (owner or tenant)',
  body: addPersonSchema,
  status: 201,
  needsMembership: true,
  response: idParams,
});
documentRoute({
  method: 'delete',
  path: '/family-members/{id}',
  summary: 'Remove a family member (owner or tenant)',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
