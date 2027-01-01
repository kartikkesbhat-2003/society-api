import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData, sendPage } from '../../utils/response';
import { pageQuerySchema } from '../../utils/validation';
import * as membershipsService from './memberships.service';
import type { JoinRequestBody, RejectRequestBody } from './memberships.validation';

export async function getMyMemberships(req: Request, res: Response): Promise<void> {
  sendData(res, await membershipsService.listMyMemberships(getAuth(req).userId));
}

export async function postJoinRequest(
  req: Request<ParamsDictionary, unknown, JoinRequestBody>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  const request = await membershipsService.requestToJoin(userId, req.body, getRequestMeta(req));
  sendData(res, request, 201);
}

export async function deleteJoinRequest(
  req: Request<{ id: string }>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  await membershipsService.withdrawRequest(userId, req.params.id, getRequestMeta(req));
  sendData(res, null);
}

export async function getJoinRequests(req: Request, res: Response): Promise<void> {
  const query = pageQuerySchema.parse(req.query);
  const { societyId } = getContext(req);
  const options = { status: 'PENDING' as const };
  sendPage(res, await membershipsService.listMembers(societyId, 'RESIDENT', query, options), query);
}

export async function approveJoinRequest(
  req: Request<{ id: string }>,
  res: Response,
): Promise<void> {
  const decision = { approve: true };
  await membershipsService.decideRequest(
    getContext(req),
    req.params.id,
    decision,
    getRequestMeta(req),
  );
  sendData(res, null);
}

export async function rejectJoinRequest(
  req: Request<{ id: string }, unknown, RejectRequestBody>,
  res: Response,
): Promise<void> {
  const decision = { approve: false, note: req.body.note };
  await membershipsService.decideRequest(
    getContext(req),
    req.params.id,
    decision,
    getRequestMeta(req),
  );
  sendData(res, null);
}
