import type { Request, Response } from 'express';
import { getContext, getFlatContext } from '../../middlewares/membership';
import { getIdempotencyKey } from '../../utils/idempotency';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import { cursorQuerySchema } from '../../utils/validation';
import * as complaintsService from './complaints.service';
import {
  complaintQuerySchema,
  type AssigneeBody,
  type ChangeStatusBody,
  type CommentBody,
  type CreateComplaintBody,
  type ReopenBody,
} from './complaints.validation';

type IdRequest<Body = unknown> = Request<{ id: string }, unknown, Body>;

export async function getComplaints(req: Request, res: Response): Promise<void> {
  const query = complaintQuerySchema.parse(req.query);
  const { items, nextCursor } = await complaintsService.listComplaints(getContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export async function getComplaint(req: IdRequest, res: Response): Promise<void> {
  sendData(res, await complaintsService.getComplaint(getContext(req), req.params.id));
}

export async function postComplaint(
  req: Request<Record<string, string>, unknown, CreateComplaintBody>,
  res: Response,
): Promise<void> {
  const complaint = await complaintsService.createComplaint(
    getFlatContext(req),
    req.body,
    getIdempotencyKey(req),
    getRequestMeta(req),
  );
  sendData(res, complaint, 201);
}

export async function patchStatus(req: IdRequest<ChangeStatusBody>, res: Response): Promise<void> {
  const { id } = req.params;
  const meta = getRequestMeta(req);
  sendData(res, await complaintsService.changeStatus(getContext(req), id, req.body, meta));
}

export async function patchAssignee(req: IdRequest<AssigneeBody>, res: Response): Promise<void> {
  const { id } = req.params;
  const { assignee } = req.body;
  const meta = getRequestMeta(req);
  sendData(res, await complaintsService.assignComplaint(getContext(req), id, assignee, meta));
}

export async function postReopen(req: IdRequest<ReopenBody>, res: Response): Promise<void> {
  const { id } = req.params;
  const { note } = req.body;
  const meta = getRequestMeta(req);
  sendData(res, await complaintsService.reopenComplaint(getFlatContext(req), id, note, meta));
}

export async function getComments(req: IdRequest, res: Response): Promise<void> {
  const query = cursorQuerySchema.parse(req.query);
  const { items, nextCursor } = await complaintsService.listComments(
    getContext(req),
    req.params.id,
    query,
  );
  sendCursorPage(res, items, nextCursor);
}

export async function postComment(req: IdRequest<CommentBody>, res: Response): Promise<void> {
  const { id } = req.params;
  sendData(res, await complaintsService.addComment(getContext(req), id, req.body), 201);
}
