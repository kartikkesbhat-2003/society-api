import { z } from 'zod';

export const acceptConsentSchema = z.object({ policyVersion: z.string().min(1).max(50) });

export type AcceptConsentBody = z.infer<typeof acceptConsentSchema>;

export const consentResultSchema = z.object({ policyVersion: z.string(), accepted: z.boolean() });
