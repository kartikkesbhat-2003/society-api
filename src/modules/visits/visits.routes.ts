import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema } from '../../utils/validation';
import * as controller from './visits.controller';
import type { VisitMove } from './visits.service';
import {
  contactSchema,
  createVisitSchema,
  decisionBodySchema,
  visitQuerySchema,
  visitSchema,
} from './visits.validation';

export const visitsRouter = Router();
const guard = requireRole('GUARD');
const anyone = requireRole('RESIDENT', 'GUARD', 'SOCIETY_ADMIN');
const MOVES: Record<VisitMove, string> = {
  entry: 'Record that an approved visitor came in',
  exit: 'Record that a visitor left',
  collected: 'Record that a parcel was collected',
  cancel: 'Cancel a request or an unused approval',
};

visitsRouter.post('/visits', guard, validateBody(createVisitSchema), controller.postVisit);
visitsRouter.get('/visits', anyone, controller.getVisits);
visitsRouter.get('/visits/:id', validateIdParam, anyone, controller.getVisit);
visitsRouter.post(
  '/visits/:id/decision',
  validateIdParam,
  requireRole('RESIDENT'),
  validateBody(decisionBodySchema),
  controller.postDecision,
);
visitsRouter.post(
  '/visits/:id/phone-decision',
  validateIdParam,
  guard,
  validateBody(decisionBodySchema),
  controller.postPhoneDecision,
);
visitsRouter.post('/visits/:id/contacts', validateIdParam, guard, controller.postContacts);

const VisitView = registerSchema('Visit', visitSchema);
const base = { needsMembership: true, params: idParams, response: VisitView };
documentRoute({
  method: 'post',
  path: '/visits',
  summary: 'Add a visitor and ask the flat for approval',
  body: createVisitSchema,
  needsIdempotencyKey: true,
  needsMembership: true,
  status: 201,
  response: VisitView,
});
documentRoute({
  method: 'get',
  path: '/visits',
  summary: 'List visits, newest first. Residents see only their flat',
  query: visitQuerySchema,
  meta: cursorMetaSchema,
  needsMembership: true,
  response: z.array(VisitView),
});
documentRoute({ ...base, method: 'get', path: '/visits/{id}', summary: 'Get a visit' });
documentRoute({
  ...base,
  method: 'post',
  path: '/visits/{id}/decision',
  summary: 'Answer a request. Only the first answer counts',
  body: decisionBodySchema,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/visits/{id}/phone-decision',
  summary: 'Record an answer that the resident gave by phone',
  body: decisionBodySchema,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/visits/{id}/contacts',
  summary: 'Get the phone numbers of the flat. Every use is recorded',
  response: z.array(registerSchema('Contact', contactSchema)),
});

for (const [move, summary] of Object.entries(MOVES) as [VisitMove, string][]) {
  visitsRouter.post(`/visits/:id/${move}`, validateIdParam, guard, controller.postMove(move));
  documentRoute({ ...base, method: 'post', path: `/visits/{id}/${move}`, summary });
}
