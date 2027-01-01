import type { Request, Response } from 'express';
import { resolveLocalFile } from '../../integrations/storage/local';
import { getContext } from '../../middlewares/membership';
import { notFound } from '../../utils/AppError';
import { sendData } from '../../utils/response';
import * as filesService from './files.service';
import { localFileQuerySchema, uploadQuerySchema } from './files.validation';

export async function postFile(req: Request, res: Response): Promise<void> {
  const query = uploadQuerySchema.parse(req.query);
  sendData(res, await filesService.uploadFile(getContext(req), query, req.body), 201);
}

/** Serves files kept by the local storage provider. The signature replaces signing in. */
export function getLocalFile(req: Request, res: Response): void {
  const { key, expires, signature } = localFileQuerySchema.parse(req.query);
  const path = resolveLocalFile(key, expires, signature);
  if (!path) throw notFound();
  res.set('Cache-Control', 'private, max-age=300');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  // The signature has already limited the request to one file.
  res.sendFile(path, { dotfiles: 'allow' });
}
