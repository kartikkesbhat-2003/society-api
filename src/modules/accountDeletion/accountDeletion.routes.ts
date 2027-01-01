import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, registerSchema } from '../../config/openapi';
import { authenticate } from '../../middlewares/authenticate';
import { validateBody } from '../../middlewares/validate';
import * as controller from './accountDeletion.controller';
import { deletionRequestSchema, requestDeletionSchema } from './accountDeletion.validation';

const PATH = '/me/deletion-request';
export const accountDeletionRouter = Router();

accountDeletionRouter.get(PATH, authenticate, controller.getRequest);
accountDeletionRouter.post(
  PATH,
  authenticate,
  validateBody(requestDeletionSchema),
  controller.postRequest,
);
accountDeletionRouter.delete(PATH, authenticate, controller.deleteRequest);

const DeletionRequest = registerSchema('DeletionRequest', deletionRequestSchema);
documentRoute({
  method: 'get',
  path: PATH,
  summary: 'Get my pending deletion request',
  response: DeletionRequest.nullable(),
});
documentRoute({
  method: 'post',
  path: PATH,
  summary: 'Request account deletion after a 30-day cancellation period',
  body: requestDeletionSchema,
  response: DeletionRequest,
  status: 201,
});
documentRoute({
  method: 'delete',
  path: PATH,
  summary: 'Cancel account deletion',
  response: z.null(),
});
