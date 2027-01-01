import type { SessionClient } from '../auth/auth.types';
import { ConsentModel } from './consents.model';

export async function consentExists(userId: string, policyVersion: string): Promise<boolean> {
  return (await ConsentModel.exists({ userId, policyVersion })) !== null;
}

/** Returns true when this is the first acceptance; the original time is never overwritten. */
export async function insertConsentOnce(
  userId: string,
  policyVersion: string,
  client: SessionClient,
): Promise<boolean> {
  const result = await ConsentModel.updateOne(
    { userId, policyVersion },
    { $setOnInsert: { acceptedAt: new Date(), client } },
    { upsert: true },
  );
  return result.upsertedCount === 1;
}
