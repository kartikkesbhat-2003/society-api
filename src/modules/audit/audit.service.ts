import { Types, type ClientSession } from 'mongoose';
import type { RequestMeta } from '../../utils/requestMeta';
import { insertAuditLog } from './audit.repository';
import type { AuditAction } from './audit.types';

interface AuditInput {
  action: AuditAction;
  /** Absent when the system, not a person, performed the action. */
  actorUserId?: string;
  societyId?: string;
  entityType: string;
  entityId: string;
  changes?: Record<string, unknown>;
  meta?: RequestMeta;
}

export async function recordAudit(input: AuditInput, session?: ClientSession): Promise<void> {
  const { action, actorUserId, societyId, entityType, entityId, changes, meta } = input;
  await insertAuditLog(
    {
      action,
      entityType,
      entityId: new Types.ObjectId(entityId),
      ...(actorUserId && { actorUserId: new Types.ObjectId(actorUserId) }),
      ...(societyId && { societyId: new Types.ObjectId(societyId) }),
      ...(changes && { changes }),
      ...(meta && { requestId: meta.requestId }),
      ...(meta?.ip && { ip: meta.ip }),
    },
    session,
  );
}
