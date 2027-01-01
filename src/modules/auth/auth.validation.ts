import { z } from 'zod';
import { OTP_LENGTH } from '../../config/constants';
import { phoneSchema } from '../../utils/phone';
import { SESSION_CLIENTS } from './auth.types';

export const requestOtpSchema = z.object({ phone: phoneSchema });
export type RequestOtpBody = z.output<typeof requestOtpSchema>;

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`),
  client: z.enum(SESSION_CLIENTS),
  deviceName: z.string().trim().min(1).max(100).default('Unknown device'),
});
export type VerifyOtpBody = z.output<typeof verifyOtpSchema>;

/** Mobile apps send the token here. The dashboard sends nothing and uses its cookie. */
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200).optional() });
export type RefreshBody = z.output<typeof refreshSchema>;

export const otpRequestedSchema = z.object({
  resendAfterSeconds: z.number().int(),
  expiresInSeconds: z.number().int(),
  /** The code itself. Only with SHOW_OTP_ON_SCREEN, which production refuses. */
  devCode: z.string().optional(),
});

export const authTokensSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: z.iso.datetime(),
  refreshToken: z.string().optional().describe('Mobile apps only. The dashboard gets a cookie.'),
});

export const csrfTokenSchema = z.object({ csrfToken: z.string() });

export const sessionViewSchema = z.object({
  id: z.string(),
  client: z.enum(SESSION_CLIENTS),
  deviceName: z.string(),
  signedInAt: z.iso.datetime(),
  lastActiveAt: z.iso.datetime(),
  isCurrent: z.boolean(),
});
export type SessionView = z.infer<typeof sessionViewSchema>;
