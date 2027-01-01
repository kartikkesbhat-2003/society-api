import { Router } from 'express';
import { documentRoute } from '../../config/openapi';
import { authenticate } from '../../middlewares/authenticate';
import { validateBody } from '../../middlewares/validate';
import * as controller from './consents.controller';
import { acceptConsentSchema, consentResultSchema } from './consents.validation';

export const consentsRouter = Router();

consentsRouter.post(
  '/me/consents',
  authenticate,
  validateBody(acceptConsentSchema),
  controller.postConsent,
);

documentRoute({
  method: 'post',
  path: '/me/consents',
  summary: 'Accept the current privacy policy',
  body: acceptConsentSchema,
  response: consentResultSchema,
});
