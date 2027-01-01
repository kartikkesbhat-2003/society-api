import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const PASSCODE_STATUSES = ['ACTIVE', 'REVOKED', 'EXPIRED'] as const;
export type PasscodeStatus = (typeof PASSCODE_STATUSES)[number];

export interface Passcode {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  flatId: Types.ObjectId;
  /** The resident's membership. The code stops working when it ends. */
  createdBy: Types.ObjectId;
  guestName: string;
  /** Used to find the code. */
  codeHash: string;
  /** Used to show the code to the flat again. */
  codeEncrypted: string;
  validFrom: Date;
  validUntil: Date;
  maxEntries: number;
  usedEntries: number;
  status: PasscodeStatus;
  createdAt: Date;
}

export interface PasscodeRow extends Passcode, FlatJoin {}
