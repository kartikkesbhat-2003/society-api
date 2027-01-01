import { processNextImport } from '../../modules/imports/imports.service';
import type { JobDefinition } from '../runner';

export const residentImportsJob: JobDefinition = {
  name: 'resident-imports',
  // Checked on every poll, because an admin is waiting for the result.
  intervalMs: 0,
  run: processNextImport,
};
