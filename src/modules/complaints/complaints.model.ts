import { model, Schema } from 'mongoose';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  type Complaint,
  type ComplaintComment,
  type StatusChange,
} from './complaints.types';

const photoSchema = new Schema<Complaint['photos'][number]>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    storageKey: { type: String, required: true },
  },
  { _id: false },
);

const statusChangeSchema = new Schema<StatusChange>(
  {
    status: { type: String, enum: COMPLAINT_STATUSES, required: true },
    byMembershipId: { type: Schema.Types.ObjectId, required: true },
    note: { type: String },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const complaintSchema = new Schema<Complaint>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    number: { type: Number, required: true },
    flatId: { type: Schema.Types.ObjectId, required: true },
    raisedBy: { type: Schema.Types.ObjectId, required: true },
    category: { type: String, enum: COMPLAINT_CATEGORIES, required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    photos: { type: [photoSchema], required: true },
    status: { type: String, enum: COMPLAINT_STATUSES, required: true },
    assignee: { type: String },
    history: { type: [statusChangeSchema], required: true },
    finishedAt: { type: Date },
    idempotencyKey: { type: String, required: true },
  },
  { timestamps: true },
);
complaintSchema.index({ societyId: 1, number: 1 }, { unique: true });
complaintSchema.index({ societyId: 1, _id: -1 });
complaintSchema.index({ societyId: 1, status: 1, _id: -1 });
complaintSchema.index({ societyId: 1, flatId: 1, _id: -1 });
// A repeated request on poor signal finds the first complaint instead of adding a second.
complaintSchema.index({ raisedBy: 1, idempotencyKey: 1 }, { unique: true });

export const ComplaintModel = model('Complaint', complaintSchema, 'complaints');

const commentSchema = new Schema<ComplaintComment>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    complaintId: { type: Schema.Types.ObjectId, required: true },
    authorMembershipId: { type: Schema.Types.ObjectId, required: true },
    body: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
commentSchema.index({ societyId: 1, complaintId: 1, _id: -1 });

export const ComplaintCommentModel = model('ComplaintComment', commentSchema, 'complaintComments');
