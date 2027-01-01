import type { Response } from 'express';

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export function sendPage<T>(
  res: Response,
  { items, total }: Page<T>,
  { page, limit }: { page: number; limit: number },
): void {
  const meta: PageMeta = { page, limit, total };
  res.status(200).json({ success: true, data: items, meta });
}

export function sendCursorPage(res: Response, items: unknown[], nextCursor: string | null): void {
  res.status(200).json({ success: true, data: items, meta: { nextCursor } });
}

export function sendData(res: Response, data: unknown, status = 200): void {
  res.status(status).json({ success: true, data });
}
