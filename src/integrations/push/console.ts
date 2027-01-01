import { logger } from '../../config/logger';
import type { PushProvider } from './types';

/** Development only. The environment schema refuses this provider in production. */
export const consolePushProvider: PushProvider = {
  send(messages) {
    for (const { title, body } of messages) logger.info(`[DEV PUSH] ${title}: ${body}`);
    return Promise.resolve(messages.map(() => ({ status: 'sent', ticketId: '' })));
  },
  findUnregistered: () => Promise.resolve([]),
};
