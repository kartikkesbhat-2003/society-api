import { model, Schema } from 'mongoose';
import type { AuditLog } from './audit.types';

const auditLogSchema = new Schema<AuditLog>(
  {
    societyId: { type: Schema.Types.ObjectId },
    actorUserId: { type: Schema.Types.ObjectId },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    changes: { type: Schema.Types.Mixed },
    ip: { type: String },
    requestId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
auditLogSchema.index({ societyId: 1, _id: -1 });
auditLogSchema.index({ actorUserId: 1, _id: -1 });
auditLogSchema.index({ action: 1, _id: -1 });

export const AuditLogModel = model('AuditLog', auditLogSchema, 'auditLogs');
