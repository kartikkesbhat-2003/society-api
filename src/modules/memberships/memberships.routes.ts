import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { authenticate } from '../../middlewares/authenticate';
import { requireConsent } from '../../middlewares/consent';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { pageMetaSchema, pageQuerySchema } from '../../utils/validation';
import * as controller from './memberships.controller';
import {
  joinRequestSchema,
  memberSchema,
  myMembershipSchema,
  rejectRequestSchema,
} from './memberships.validation';

export const membershipsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

membershipsRouter.get('/me/memberships', authenticate, controller.getMyMemberships);
membershipsRouter.post(
  '/join-requests',
  authenticate,
  requireConsent,
  validateBody(joinRequestSchema),
  controller.postJoinRequest,
);
membershipsRouter.delete(
  '/join-requests/:id',
  validateIdParam,
  authenticate,
  controller.deleteJoinRequest,
);
membershipsRouter.get('/join-requests', admin, controller.getJoinRequests);
membershipsRouter.post(
  '/join-requests/:id/approve',
  validateIdParam,
  admin,
  controller.approveJoinRequest,
);
membershipsRouter.post(
  '/join-requests/:id/reject',
  validateIdParam,
  admin,
  validateBody(rejectRequestSchema),
  controller.rejectJoinRequest,
);

const Member = registerSchema('Member', memberSchema);
const MyMembership = registerSchema('MyMembership', myMembershipSchema);
documentRoute({
  method: 'get',
  path: '/me/memberships',
  summary: 'List my societies, roles, flats and requests',
  response: z.array(MyMembership),
});
documentRoute({
  method: 'post',
  path: '/join-requests',
  summary: 'Ask to join a flat',
  body: joinRequestSchema,
  status: 201,
  response: idParams,
});
documentRoute({
  method: 'delete',
  path: '/join-requests/{id}',
  summary: 'Withdraw my request, or clear a rejected one',
  params: idParams,
  response: z.null(),
});
documentRoute({
  method: 'get',
  path: '/join-requests',
  summary: 'List requests waiting for a decision',
  query: pageQuerySchema,
  meta: pageMetaSchema,
  needsMembership: true,
  response: z.array(Member),
});
documentRoute({
  method: 'post',
  path: '/join-requests/{id}/approve',
  summary: 'Approve a request',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
documentRoute({
  method: 'post',
  path: '/join-requests/{id}/reject',
  summary: 'Reject a request',
  body: rejectRequestSchema,
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
