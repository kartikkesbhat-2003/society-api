import type { Types } from 'mongoose';

export const NOTICE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export interface Attachment {
  fileId: Types.ObjectId;
  storageKey: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface Notice {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  title: string;
  body: string;
  /** Empty means everyone, guards included. */
  towerIds: Types.ObjectId[];
  isPinned: boolean;
  status: NoticeStatus;
  attachments: Attachment[];
  createdBy: Types.ObjectId;
  /** When it was published, or created while it is a draft. Lists are sorted by this. */
  listedAt: Date;
  publishedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
}

/** Kept per person, so someone with two flats reads a notice once. */
export interface NoticeRead {
  societyId: Types.ObjectId;
  noticeId: Types.ObjectId;
  userId: Types.ObjectId;
  readAt: Date;
}
