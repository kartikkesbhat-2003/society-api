import type { Types } from 'mongoose';

export const FILE_PURPOSES = ['VISITOR_PHOTO', 'NOTICE_ATTACHMENT', 'COMPLAINT_PHOTO'] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];

export interface StoredFile {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  purpose: FilePurpose;
  storageKey: string;
  mimeType: string;
  /** The name on the uploader's device. */
  name?: string;
  size: number;
  /** The record that uses this file. */
  linkedTo?: Types.ObjectId;
  deleteAfter?: Date;
}
