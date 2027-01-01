import { z } from 'zod';
import { FILE_PURPOSES } from './files.types';

export const uploadQuerySchema = z.object({
  purpose: z.enum(FILE_PURPOSES),
  name: z.string().trim().min(1).max(120).optional(),
});
export type UploadQuery = z.output<typeof uploadQuerySchema>;
export const uploadedFileSchema = z.object({ id: z.string() });
export type UploadedFile = z.infer<typeof uploadedFileSchema>;

export const localFileQuerySchema = z.object({
  key: z.string(),
  expires: z.string(),
  signature: z.string(),
});
