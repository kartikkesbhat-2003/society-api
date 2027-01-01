import { z } from 'zod';
import { PAYMENT_PROVIDERS } from './paymentAccounts.types';

export const saveAccountSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('RAZORPAY'),
    keyId: z
      .string()
      .trim()
      .regex(/^rzp_(test|live)_\w{8,40}$/, 'Enter the key ID, which starts with rzp_'),
    keySecret: z.string().trim().min(8, 'Enter the key secret').max(100),
    /** Chosen by the admin and entered in Razorpay as well. */
    webhookSecret: z.string().trim().min(16, 'Use at least 16 characters').max(100),
  }),
  /** Pretend payments. Refused in production. */
  z.object({ provider: z.literal('TEST') }),
]);
export type SaveAccountBody = z.output<typeof saveAccountSchema>;

export const updateAccountSchema = z.object({ isActive: z.boolean() });
export type UpdateAccountBody = z.output<typeof updateAccountSchema>;

export const paymentAccountSchema = z.object({
  account: z
    .object({
      provider: z.enum(PAYMENT_PROVIDERS),
      keyId: z.string().nullable(),
      /** Whether real money moves. */
      isLive: z.boolean(),
      isActive: z.boolean(),
    })
    .nullable(),
  /** To be entered in Razorpay, after the address of the API. */
  webhookPath: z.string(),
  isTestAllowed: z.boolean(),
});
export type PaymentAccountView = z.infer<typeof paymentAccountSchema>;
