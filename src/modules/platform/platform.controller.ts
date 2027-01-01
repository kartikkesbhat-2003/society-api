import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData, sendPage } from '../../utils/response';
import { pageQuerySchema } from '../../utils/validation';
import type { AddPersonBody } from '../guards/guards.validation';
import * as societiesService from '../societies/societies.service';
import type { CreateSocietyBody, UpdateSocietyBody } from '../societies/societies.validation';
import * as platformService from './platform.service';
import { auditQuerySchema } from './platform.validation';

export async function getSocieties(req: Request, res: Response): Promise<void> {
  const query = pageQuerySchema.parse(req.query);
  sendPage(res, await platformService.listSocieties(query), query);
}

export async function postSociety(
  req: Request<ParamsDictionary, unknown, CreateSocietyBody>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  const society = await platformService.createSociety(userId, req.body, getRequestMeta(req));
  sendData(res, society, 201);
}

export async function getSociety(req: Request<{ id: string }>, res: Response): Promise<void> {
  sendData(res, await platformService.getSocietyDetail(req.params.id));
}

export async function patchSociety(
  req: Request<{ id: string }, unknown, UpdateSocietyBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const actor = { userId: getAuth(req).userId, societyId: id };
  await societiesService.updateSociety(actor, req.body, getRequestMeta(req));
  sendData(res, await platformService.getSocietyDetail(id));
}

export async function activateSociety(req: Request<{ id: string }>, res: Response): Promise<void> {
  const { userId } = getAuth(req);
  const meta = getRequestMeta(req);
  sendData(res, await platformService.setSocietyActive(userId, req.params.id, true, meta));
}

export async function deactivateSociety(
  req: Request<{ id: string }>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  const meta = getRequestMeta(req);
  sendData(res, await platformService.setSocietyActive(userId, req.params.id, false, meta));
}

export async function postAdmin(
  req: Request<{ id: string }, unknown, AddPersonBody>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  const meta = getRequestMeta(req);
  sendData(res, await platformService.assignAdmin(userId, req.params.id, req.body, meta), 201);
}

export async function deleteAdmin(
  req: Request<{ id: string; membershipId: string }>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  const { id, membershipId } = req.params;
  await platformService.removeAdmin(userId, id, membershipId, getRequestMeta(req));
  sendData(res, null);
}

export async function getUsage(_req: Request, res: Response): Promise<void> {
  sendData(res, await platformService.getUsage());
}

export async function getAuditLogs(req: Request, res: Response): Promise<void> {
  const page = await platformService.listAuditLogs(auditQuerySchema.parse(req.query));
  sendCursorPage(res, page.items, page.nextCursor);
}
