import type { Types } from 'mongoose';

export const SESSION_CLIENTS = ['RESIDENT', 'GUARD', 'DASHBOARD'] as const;
export type SessionClient = (typeof SESSION_CLIENTS)[number];

export interface OtpChallenge {
  _id: Types.ObjectId;
  phone: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  consumedAt?: Date;
}

export interface Session {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  client: SessionClient;
  tokenHash: string;
  previousTokenHashes: string[];
  rotatedAt: Date;
  deviceName: string;
  /** The gate a guard chose for this shift. */
  gateId?: Types.ObjectId;
  expiresAt: Date;
  revokedAt?: Date;
  createdAt: Date;
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  client: SessionClient;
  isPlatformAdmin: boolean;
}

export interface IssuedTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
}
