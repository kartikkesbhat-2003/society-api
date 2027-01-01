import type { Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getContext, getFlatContext } from '../../middlewares/membership';
import { getIdempotencyKey } from '../../utils/idempotency';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import * as visitsService from './visits.service';
import { visitQuerySchema, type CreateVisitBody, type DecisionBody } from './visits.validation';

type IdRequest = Request<{ id: string }>;
type DecisionRequest = Request<{ id: string }, unknown, DecisionBody>;

export function getGuardAction(req: Pick<Request, 'app' | 'get'>): visitsService.GuardAction {
  return {
    sessionId: getAuth(req).sessionId,
    idempotencyKey: getIdempotencyKey(req),
  };
}

export async function postVisit(
  req: Request<ParamsDictionary, unknown, CreateVisitBody>,
  res: Response,
): Promise<void> {
  const visit = await visitsService.createVisit(getContext(req), req.body, getGuardAction(req));
  sendData(res, visit, 201);
}

export async function getVisits(req: Request, res: Response): Promise<void> {
  const query = visitQuerySchema.parse(req.query);
  const { items, nextCursor } = await visitsService.listVisits(getContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export async function getVisit(req: IdRequest, res: Response): Promise<void> {
  sendData(res, await visitsService.getVisit(getContext(req), req.params.id));
}

export async function postDecision(req: DecisionRequest, res: Response): Promise<void> {
  const { decision } = req.body;
  sendData(res, await visitsService.decideInApp(getFlatContext(req), req.params.id, decision));
}

export async function postPhoneDecision(req: DecisionRequest, res: Response): Promise<void> {
  const { params, body } = req;
  const context = getContext(req);
  const meta = getRequestMeta(req);
  sendData(res, await visitsService.decideByPhone(context, params.id, body.decision, meta));
}

export async function postContacts(req: IdRequest, res: Response): Promise<void> {
  const { id } = req.params;
  sendData(res, await visitsService.revealContacts(getContext(req), id, getRequestMeta(req)));
}

export const postMove =
  (move: visitsService.VisitMove): RequestHandler<{ id: string }> =>
  async (req, res) => {
    sendData(res, await visitsService.moveVisit(getContext(req), req.params.id, move));
  };
