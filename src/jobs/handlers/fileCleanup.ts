import { MINUTE } from '../../config/constants';
import { deleteExpiredFiles } from '../../modules/files/files.service';
import type { JobDefinition } from '../runner';

export const fileCleanupJob: JobDefinition = {
  name: 'file-cleanup',
  intervalMs: 10 * MINUTE,
  run: deleteExpiredFiles,
};
