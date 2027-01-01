import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema, cursorQuerySchema } from '../../utils/validation';
import * as controller from './complaints.controller';
import {
  assigneeSchema,
  changeStatusSchema,
  commentBodySchema,
  commentSchema,
  complaintDetailSchema,
  complaintQuerySchema,
  complaintSchema,
  createComplaintSchema,
  reopenSchema,
} from './complaints.validation';

export const complaintsRouter = Router();
const anyone = requireRole('RESIDENT', 'SOCIETY_ADMIN');
const resident = requireRole('RESIDENT');
const admin = requireRole('SOCIETY_ADMIN');

complaintsRouter.get('/complaints', anyone, controller.getComplaints);
complaintsRouter.post(
  '/complaints',
  resident,
  validateBody(createComplaintSchema),
  controller.postComplaint,
);
complaintsRouter.get('/complaints/:id', validateIdParam, anyone, controller.getComplaint);
complaintsRouter.patch(
  '/complaints/:id/status',
  validateIdParam,
  admin,
  validateBody(changeStatusSchema),
  controller.patchStatus,
);
complaintsRouter.patch(
  '/complaints/:id/assignee',
  validateIdParam,
  admin,
  validateBody(assigneeSchema),
  controller.patchAssignee,
);
complaintsRouter.post(
  '/complaints/:id/reopen',
  validateIdParam,
  resident,
  validateBody(reopenSchema),
  controller.postReopen,
);
complaintsRouter.get('/complaints/:id/comments', validateIdParam, anyone, controller.getComments);
complaintsRouter.post(
  '/complaints/:id/comments',
  validateIdParam,
  anyone,
  validateBody(commentBodySchema),
  controller.postComment,
);

const Complaint = registerSchema('Complaint', complaintSchema);
const ComplaintDetail = registerSchema('ComplaintDetail', complaintDetailSchema);
const Comment = registerSchema('ComplaintComment', commentSchema);
const base = { needsMembership: true } as const;
documentRoute({
  ...base,
  method: 'get',
  path: '/complaints',
  summary: 'List complaints, newest first. Residents see only their flat',
  query: complaintQuerySchema,
  meta: cursorMetaSchema,
  response: z.array(Complaint),
});
documentRoute({
  ...base,
  method: 'post',
  path: '/complaints',
  summary: 'Raise a complaint',
  body: createComplaintSchema,
  needsIdempotencyKey: true,
  status: 201,
  response: ComplaintDetail,
});
documentRoute({
  ...base,
  method: 'get',
  path: '/complaints/{id}',
  summary: 'Get a complaint with its photos and history',
  params: idParams,
  response: ComplaintDetail,
});
documentRoute({
  ...base,
  method: 'patch',
  path: '/complaints/{id}/status',
  summary: 'Change the status and notify the flat. Closing needs a note',
  params: idParams,
  body: changeStatusSchema,
  response: ComplaintDetail,
});
documentRoute({
  ...base,
  method: 'patch',
  path: '/complaints/{id}/assignee',
  summary: 'Record who will do the work',
  params: idParams,
  body: assigneeSchema,
  response: ComplaintDetail,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/complaints/{id}/reopen',
  summary: 'Reopen a complaint within 7 days of its end',
  params: idParams,
  body: reopenSchema,
  response: ComplaintDetail,
});
documentRoute({
  ...base,
  method: 'get',
  path: '/complaints/{id}/comments',
  summary: 'List comments, newest first',
  params: idParams,
  query: cursorQuerySchema,
  meta: cursorMetaSchema,
  response: z.array(Comment),
});
documentRoute({
  ...base,
  method: 'post',
  path: '/complaints/{id}/comments',
  summary: 'Add a comment and notify the other side',
  params: idParams,
  body: commentBodySchema,
  status: 201,
  response: Comment,
});
