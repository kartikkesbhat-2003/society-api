import { logger } from '../../config/logger';
import type { SmsProvider } from './types';

/** Development only. The environment schema refuses this provider in production. */
export const consoleSmsProvider: SmsProvider = {
  sendOtp(phone, code) {
    logger.info(`[DEV SMS] OTP for ${phone} is ${code}`);
    return Promise.resolve();
  },
};
