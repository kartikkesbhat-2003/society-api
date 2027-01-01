import { model, Schema } from 'mongoose';
import { NOTICE_STATUSES, type Attachment, type Notice, type NoticeRead } from './notices.types';

const attachmentSchema = new Schema<Attachment>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    storageKey: { type: String, required: true },
    name: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false },
);

const noticeSchema = new Schema<Notice>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    towerIds: { type: [Schema.Types.ObjectId], required: true },
    isPinned: { type: Boolean, required: true },
    status: { type: String, enum: NOTICE_STATUSES, required: true, default: 'DRAFT' },
    attachments: { type: [attachmentSchema], required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    listedAt: { type: Date, required: true },
    publishedAt: { type: Date },
    expiresAt: { type: Date },
  },
  { timestamps: true },
);
noticeSchema.index({ societyId: 1, status: 1, isPinned: -1, listedAt: -1, _id: -1 });

export const NoticeModel = model('Notice', noticeSchema, 'notices');

const noticeReadSchema = new Schema<NoticeRead>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    noticeId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    readAt: { type: Date, required: true },
  },
  { versionKey: false },
);
noticeReadSchema.index({ noticeId: 1, userId: 1 }, { unique: true });

export const NoticeReadModel = model('NoticeRead', noticeReadSchema, 'noticeReads');
