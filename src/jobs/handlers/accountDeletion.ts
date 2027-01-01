import { HOUR } from '../../config/constants';
import { processDueDeletions } from '../../modules/accountDeletion/accountDeletion.service';
import type { JobDefinition } from '../runner';

export const accountDeletionJob: JobDefinition = {
  name: 'account-deletion',
  intervalMs: HOUR,
  run: processDueDeletions,
};
