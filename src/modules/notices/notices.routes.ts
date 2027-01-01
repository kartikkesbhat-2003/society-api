import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './notices.controller';
import {
  createNoticeSchema,
  noticeMetaSchema,
  noticeQuerySchema,
  noticeSchema,
  updateNoticeSchema,
} from './notices.validation';

export const noticesRouter = Router();
const anyone = requireRole('RESIDENT', 'GUARD', 'SOCIETY_ADMIN');
const reader = requireRole('RESIDENT', 'GUARD');
const admin = requireRole('SOCIETY_ADMIN');

noticesRouter.get('/notices', anyone, controller.getNotices);
noticesRouter.post('/notices', admin, validateBody(createNoticeSchema), controller.postNotice);
noticesRouter.get('/notices/:id', validateIdParam, anyone, controller.getNotice);
noticesRouter.patch(
  '/notices/:id',
  validateIdParam,
  admin,
  validateBody(updateNoticeSchema),
  controller.patchNotice,
);
noticesRouter.delete('/notices/:id', validateIdParam, admin, controller.deleteNotice);
noticesRouter.post('/notices/:id/publish', validateIdParam, admin, controller.postPublish);
noticesRouter.post('/notices/:id/read', validateIdParam, reader, controller.postRead);

const Notice = registerSchema('Notice', noticeSchema);
const base = { needsMembership: true } as const;
documentRoute({
  ...base,
  method: 'get',
  path: '/notices',
  summary: 'List notices, pinned first. Residents and guards see only those meant for them',
  query: noticeQuerySchema,
  meta: noticeMetaSchema,
  response: z.array(Notice),
});
documentRoute({
  ...base,
  method: 'post',
  path: '/notices',
  summary: 'Create a draft',
  body: createNoticeSchema,
  status: 201,
  response: Notice,
});
documentRoute({
  ...base,
  method: 'get',
  path: '/notices/{id}',
  summary: 'Get a notice. Admins also see how many people have read it',
  params: idParams,
  response: Notice,
});
documentRoute({
  ...base,
  method: 'patch',
  path: '/notices/{id}',
  summary: 'Edit a notice',
  params: idParams,
  body: updateNoticeSchema,
  response: Notice,
});
documentRoute({
  ...base,
  method: 'delete',
  path: '/notices/{id}',
  summary: 'Delete a draft, or archive a published notice',
  params: idParams,
  response: z.null(),
});
documentRoute({
  ...base,
  method: 'post',
  path: '/notices/{id}/publish',
  summary: 'Publish a draft and notify its audience',
  params: idParams,
  response: Notice,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/notices/{id}/read',
  summary: 'Mark a notice as read',
  params: idParams,
  response: z.null(),
});
