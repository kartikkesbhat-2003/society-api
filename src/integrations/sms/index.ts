import { env } from '../../config/env';
import { consoleSmsProvider } from './console';
import { createMsg91Provider } from './msg91';
import type { SmsProvider } from './types';

function selectProvider(): SmsProvider {
  if (env.SMS_PROVIDER === 'msg91' && env.MSG91_AUTH_KEY && env.MSG91_OTP_TEMPLATE_ID) {
    return createMsg91Provider({
      authKey: env.MSG91_AUTH_KEY,
      templateId: env.MSG91_OTP_TEMPLATE_ID,
      otpVariable: env.MSG91_OTP_VARIABLE,
    });
  }
  return consoleSmsProvider;
}

export const smsProvider = selectProvider();
