import type { Request } from 'express';

export interface RequestMeta {
  ip: string | undefined;
  requestId: string;
}

/** The app always generates string IDs; the logger's type also allows other values. */
export function getRequestId(req: Request): string {
  return typeof req.id === 'string' ? req.id : '';
}

export function getRequestMeta(req: Request): RequestMeta {
  return { ip: req.ip, requestId: getRequestId(req) };
}
