import { deliverPushes } from '../../modules/notifications/push.service';
import type { JobDefinition } from '../runner';

export const pushDeliveryJob: JobDefinition = {
  name: 'push-delivery',
  // Messages are sent at once. This only retries those that failed.
  intervalMs: 0,
  run: deliverPushes,
};
