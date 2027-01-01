import type { ClientSession } from 'mongoose';
import { AuditLogModel } from './audit.model';
import type { AuditAction, AuditLog } from './audit.types';

export type StoredAuditLog = AuditLog & Required<Pick<AuditLog, '_id' | 'createdAt'>>;

export interface AuditFilter {
  societyId?: string | undefined;
  action?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

/** Newest first. ObjectIds increase over time, so the last ID doubles as the cursor. */
export function findAuditLogs(filter: AuditFilter): Promise<StoredAuditLog[]> {
  const { societyId, action, cursor, limit } = filter;
  return AuditLogModel.find({
    ...(societyId && { societyId }),
    ...(action && { action: action as AuditAction }),
    ...(cursor && { _id: { $lt: cursor } }),
  })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<StoredAuditLog[]>()
    .exec();
}

export async function insertAuditLog(entry: AuditLog, session?: ClientSession): Promise<void> {
  await AuditLogModel.create([entry], session ? { session } : {});
}
