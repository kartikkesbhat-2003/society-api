import { Router } from 'express';
import { z } from 'zod';
import { HOUR, MINUTE } from '../../config/constants';
import { documentRoute, registerSchema } from '../../config/openapi';
import { authenticate } from '../../middlewares/authenticate';
import { rateLimitByIp } from '../../middlewares/rateLimit';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './auth.controller';
import {
  authTokensSchema,
  csrfTokenSchema,
  otpRequestedSchema,
  refreshSchema,
  requestOtpSchema,
  sessionViewSchema,
  verifyOtpSchema,
} from './auth.validation';

export const authRouter = Router();

// IP limits are generous because a whole society may share one Wi-Fi address.
// The strict limits are per phone number, in the service.
authRouter.get('/auth/csrf', controller.getCsrf);
authRouter.post(
  '/auth/otp/request',
  rateLimitByIp('otp-request', 30, HOUR),
  validateBody(requestOtpSchema),
  controller.postRequestOtp,
);
authRouter.post(
  '/auth/otp/verify',
  rateLimitByIp('otp-verify', 60, 15 * MINUTE),
  validateBody(verifyOtpSchema),
  controller.postVerifyOtp,
);
authRouter.post(
  '/auth/refresh',
  rateLimitByIp('refresh', 300, 15 * MINUTE),
  validateBody(refreshSchema),
  controller.postRefresh,
);
authRouter.post('/auth/logout', authenticate, controller.postLogout);
authRouter.get('/auth/sessions', authenticate, controller.getSessions);
authRouter.delete('/auth/sessions', authenticate, controller.deleteAllSessions);
authRouter.delete('/auth/sessions/:id', authenticate, validateIdParam, controller.deleteSession);

const AuthTokens = registerSchema('AuthTokens', authTokensSchema);
const Session = registerSchema('Session', sessionViewSchema);

documentRoute({
  method: 'get',
  path: '/auth/csrf',
  summary: 'Issue a CSRF token (dashboard)',
  response: registerSchema('CsrfToken', csrfTokenSchema),
  isPublic: true,
});
documentRoute({
  method: 'post',
  path: '/auth/otp/request',
  summary: 'Send a sign-in code by SMS',
  body: requestOtpSchema,
  response: registerSchema('OtpRequested', otpRequestedSchema),
  isPublic: true,
});
documentRoute({
  method: 'post',
  path: '/auth/otp/verify',
  summary: 'Verify the code and start a session. The DASHBOARD client requires a CSRF token',
  body: verifyOtpSchema,
  response: AuthTokens,
  isPublic: true,
});
documentRoute({
  method: 'post',
  path: '/auth/refresh',
  summary: 'Rotate tokens. Send the token in the body, or use the cookie with a CSRF token',
  body: refreshSchema,
  response: AuthTokens,
  isPublic: true,
});
documentRoute({
  method: 'post',
  path: '/auth/logout',
  summary: 'End this session',
  response: z.null(),
});
documentRoute({
  method: 'get',
  path: '/auth/sessions',
  summary: 'List my active sessions',
  response: z.array(Session),
});
documentRoute({
  method: 'delete',
  path: '/auth/sessions',
  summary: 'End all my sessions, including this one',
  response: z.null(),
});
documentRoute({
  method: 'delete',
  path: '/auth/sessions/{id}',
  summary: 'End one of my sessions',
  params: z.object({ id: z.string() }),
  response: z.null(),
});
