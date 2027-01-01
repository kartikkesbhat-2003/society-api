import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as consentsService from './consents.service';
import type { AcceptConsentBody } from './consents.validation';

export async function postConsent(
  req: Request<ParamsDictionary, unknown, AcceptConsentBody>,
  res: Response,
): Promise<void> {
  const { policyVersion } = req.body;
  sendData(
    res,
    await consentsService.acceptPolicy(getAuth(req), policyVersion, getRequestMeta(req)),
  );
}
