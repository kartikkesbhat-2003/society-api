import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema, cursorQuerySchema } from '../../utils/validation';
import { visitSchema } from '../visits/visits.validation';
import * as controller from './passcodes.controller';
import {
  createPasscodeSchema,
  passcodeEntrySchema,
  passcodeSchema,
  verifiedPasscodeSchema,
  verifyPasscodeSchema,
} from './passcodes.validation';

export const passcodesRouter = Router();
const resident = requireRole('RESIDENT');
const guard = requireRole('GUARD');

passcodesRouter.get('/passcodes', resident, controller.getPasscodes);
passcodesRouter.post(
  '/passcodes',
  resident,
  validateBody(createPasscodeSchema),
  controller.postPasscode,
);
passcodesRouter.delete('/passcodes/:id', validateIdParam, resident, controller.deletePasscode);
passcodesRouter.post(
  '/passcodes/verify',
  guard,
  validateBody(verifyPasscodeSchema),
  controller.postVerify,
);
passcodesRouter.post(
  '/passcodes/:id/entry',
  validateIdParam,
  guard,
  validateBody(passcodeEntrySchema),
  controller.postEntry,
);

const PasscodeResponse = registerSchema('Passcode', passcodeSchema);
documentRoute({
  method: 'get',
  path: '/passcodes',
  summary: 'List the passcodes of my flat',
  query: cursorQuerySchema,
  meta: cursorMetaSchema,
  needsMembership: true,
  response: z.array(PasscodeResponse),
});
documentRoute({
  method: 'post',
  path: '/passcodes',
  summary: 'Create a passcode for a guest',
  body: createPasscodeSchema,
  status: 201,
  needsMembership: true,
  response: PasscodeResponse,
});
documentRoute({
  method: 'delete',
  path: '/passcodes/{id}',
  summary: 'Cancel a passcode',
  params: idParams,
  needsMembership: true,
  response: z.null(),
});
documentRoute({
  method: 'post',
  path: '/passcodes/verify',
  summary: 'Check a passcode without using it',
  body: verifyPasscodeSchema,
  needsMembership: true,
  response: registerSchema('VerifiedPasscode', verifiedPasscodeSchema),
});
documentRoute({
  method: 'post',
  path: '/passcodes/{id}/entry',
  summary: 'Use a passcode and record the entry',
  params: idParams,
  body: passcodeEntrySchema,
  needsIdempotencyKey: true,
  needsMembership: true,
  status: 201,
  response: visitSchema,
});
