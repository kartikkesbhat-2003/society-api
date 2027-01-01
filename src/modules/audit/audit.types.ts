import type { Types } from 'mongoose';

export type AuditAction =
  | 'auth.login'
  | 'auth.logout'
  | 'auth.session_revoked'
  | 'auth.all_sessions_revoked'
  | 'auth.refresh_reuse_detected'
  | 'user.profile_updated'
  | 'user.consent_accepted'
  | 'user.deletion_requested'
  | 'user.deletion_cancelled'
  | 'user.deleted'
  | 'society.created'
  | 'society.updated'
  | 'society.activated'
  | 'society.deactivated'
  | 'tower.created'
  | 'tower.updated'
  | 'tower.deleted'
  | 'flat.created'
  | 'flat.bulk_created'
  | 'flat.updated'
  | 'flat.deleted'
  | 'gate.created'
  | 'gate.updated'
  | 'gate.deleted'
  | 'membership.requested'
  | 'membership.withdrawn'
  | 'membership.approved'
  | 'membership.rejected'
  | 'membership.added'
  | 'membership.updated'
  | 'membership.removed'
  | 'residents.import_started'
  | 'visit.contact_revealed'
  | 'visit.phone_decision'
  | 'visits.exported'
  | 'passcode.created'
  | 'passcode.revoked'
  | 'notice.created'
  | 'notice.updated'
  | 'notice.published'
  | 'notice.archived'
  | 'notice.deleted'
  | 'complaint.created'
  | 'complaint.status_changed'
  | 'complaint.assigned'
  | 'complaint.reopened'
  | 'charge_head.created'
  | 'charge_head.updated'
  | 'billing_run.created'
  | 'billing_run.voided'
  | 'bill.voided'
  | 'payment_account.updated'
  | 'payment_account.status_changed'
  | 'payment.recorded'
  | 'payment.captured'
  | 'payment.reversed'
  | 'payment.resolved'
  | 'payments.exported'
  | 'defaulters.exported'
  | 'emergency.raised'
  | 'emergency.acknowledged'
  | 'emergency.resolved';

export interface AuditLog {
  _id?: Types.ObjectId;
  societyId?: Types.ObjectId;
  actorUserId?: Types.ObjectId;
  action: AuditAction;
  entityType: string;
  entityId: Types.ObjectId;
  changes?: Record<string, unknown>;
  ip?: string;
  requestId?: string;
  createdAt?: Date;
}
