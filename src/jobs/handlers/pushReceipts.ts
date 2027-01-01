import { MINUTE } from '../../config/constants';
import { checkPushReceipts } from '../../modules/notifications/push.service';
import type { JobDefinition } from '../runner';

export const pushReceiptsJob: JobDefinition = {
  name: 'push-receipts',
  intervalMs: 5 * MINUTE,
  run: checkPushReceipts,
};
