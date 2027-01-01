import { env } from '../../config/env';
import { conflict } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import type { AuthContext } from '../auth/auth.types';
import * as consentsRepository from './consents.repository';

export function hasAcceptedCurrentPolicy(userId: string): Promise<boolean> {
  return consentsRepository.consentExists(userId, env.PRIVACY_POLICY_VERSION);
}

export async function acceptPolicy(
  auth: AuthContext,
  policyVersion: string,
  meta: RequestMeta,
): Promise<{ policyVersion: string; accepted: boolean }> {
  if (policyVersion !== env.PRIVACY_POLICY_VERSION) {
    throw conflict('POLICY_OUTDATED', 'The privacy policy has changed. Please review it again.');
  }
  const isNew = await consentsRepository.insertConsentOnce(auth.userId, policyVersion, auth.client);
  if (isNew) {
    await recordAudit({
      action: 'user.consent_accepted',
      actorUserId: auth.userId,
      entityType: 'user',
      entityId: auth.userId,
      changes: { policyVersion },
      meta,
    });
  }
  return { policyVersion, accepted: true };
}
