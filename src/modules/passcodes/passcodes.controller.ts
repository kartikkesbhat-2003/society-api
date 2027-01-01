import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext, getFlatContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import { cursorQuerySchema } from '../../utils/validation';
import { getGuardAction } from '../visits/visits.controller';
import * as passcodesService from './passcodes.service';
import type {
  CreatePasscodeBody,
  PasscodeEntryBody,
  VerifyPasscodeBody,
} from './passcodes.validation';

export async function postPasscode(
  req: Request<ParamsDictionary, unknown, CreatePasscodeBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await passcodesService.createPasscode(getFlatContext(req), req.body, meta), 201);
}

export async function getPasscodes(req: Request, res: Response): Promise<void> {
  const query = cursorQuerySchema.parse(req.query);
  const { items, nextCursor } = await passcodesService.listPasscodes(getFlatContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export async function deletePasscode(req: Request<{ id: string }>, res: Response): Promise<void> {
  await passcodesService.revokePasscode(getFlatContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}

export async function postVerify(
  req: Request<ParamsDictionary, unknown, VerifyPasscodeBody>,
  res: Response,
): Promise<void> {
  sendData(res, await passcodesService.verifyPasscode(getContext(req), req.body.code));
}

export async function postEntry(
  req: Request<{ id: string }, unknown, PasscodeEntryBody>,
  res: Response,
): Promise<void> {
  const { params, body } = req;
  const action = getGuardAction(req);
  const visit = await passcodesService.enterWithPasscode(getContext(req), params.id, body, action);
  sendData(res, visit, 201);
}
