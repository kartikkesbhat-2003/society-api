import type { Types } from 'mongoose';
import type { SessionClient } from '../auth/auth.types';

export interface Consent {
  userId: Types.ObjectId;
  policyVersion: string;
  acceptedAt: Date;
  client: SessionClient;
}
