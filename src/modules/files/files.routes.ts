import { raw, Router } from 'express';
import { z } from 'zod';
import { MAX_FILE_BYTES } from '../../config/constants';
import { env } from '../../config/env';
import { documentRoute } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import * as controller from './files.controller';
import { uploadedFileSchema, uploadQuerySchema } from './files.validation';

export const filesRouter = Router();

filesRouter.post(
  '/files',
  requireRole('RESIDENT', 'GUARD', 'SOCIETY_ADMIN'),
  raw({ type: ['image/jpeg', 'image/png', 'application/pdf'], limit: MAX_FILE_BYTES }),
  controller.postFile,
);
if (env.STORAGE_PROVIDER === 'local') filesRouter.get('/files/local', controller.getLocalFile);

documentRoute({
  method: 'post',
  path: '/files',
  summary: 'Upload a JPEG or PNG image, or a PDF for a notice, of up to 5 MB',
  query: uploadQuerySchema,
  body: z.string(),
  bodyType: 'image/jpeg',
  status: 201,
  needsMembership: true,
  response: uploadedFileSchema,
});
