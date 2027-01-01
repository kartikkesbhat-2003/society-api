import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as accountsService from './paymentAccounts.service';
import type { SaveAccountBody, UpdateAccountBody } from './paymentAccounts.validation';

type NoParams = Record<string, string>;

export async function getAccount(req: Request, res: Response): Promise<void> {
  sendData(res, await accountsService.getAccount(getContext(req)));
}

export async function putAccount(
  req: Request<NoParams, unknown, SaveAccountBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await accountsService.saveAccount(getContext(req), req.body, meta));
}

export async function patchAccount(
  req: Request<NoParams, unknown, UpdateAccountBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await accountsService.updateAccount(getContext(req), req.body, meta));
}
