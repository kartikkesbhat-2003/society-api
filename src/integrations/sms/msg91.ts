import { z } from 'zod';
import type { SmsProvider } from './types';

const ENDPOINT = 'https://control.msg91.com/api/v5/flow';
const TIMEOUT_MS = 10_000;
const responseSchema = z.object({ type: z.string() });

export interface Msg91Config {
  authKey: string;
  templateId: string;
  otpVariable: string;
}

export function createMsg91Provider(config: Msg91Config): SmsProvider {
  return {
    async sendOtp(phone, code) {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          authkey: config.authKey,
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          template_id: config.templateId,
          recipients: [{ mobiles: phone.replace('+', ''), [config.otpVariable]: code }],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = responseSchema.safeParse(await response.json().catch(() => null));
      // MSG91 can report a failure in the body of a 200 response.
      if (!response.ok || !body.success || body.data.type !== 'success') {
        throw new Error(`MSG91 rejected the message (HTTP ${response.status})`);
      }
    },
  };
}
