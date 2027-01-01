import mongoose from 'mongoose';
import { ACCOUNT_DELETION_GRACE_MS } from '../../config/constants';
import { conflict, notFound } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import { deleteAllSessions } from '../auth/auth.repository';
import { removeUserMemberships } from '../memberships/memberships.repository';
import { deleteUserNotifications } from '../notifications/notifications.repository';
import { anonymiseUser, transitionUserStatus } from '../users/users.repository';
import * as deletionRepository from './accountDeletion.repository';
import type { DeletionRequest } from './accountDeletion.types';
import type { DeletionRequestView } from './accountDeletion.validation';

function toView(request: DeletionRequest): DeletionRequestView {
  return {
    requestedAt: request.createdAt.toISOString(),
    scheduledFor: request.scheduledFor.toISOString(),
  };
}

export async function getDeletionRequest(userId: string): Promise<DeletionRequestView | null> {
  const request = await deletionRepository.findPendingRequest(userId);
  return request && toView(request);
}

export async function requestDeletion(
  userId: string,
  reason: string | undefined,
  meta: RequestMeta,
): Promise<DeletionRequestView> {
  return mongoose.connection.transaction(async (session) => {
    if (!(await transitionUserStatus(userId, 'ACTIVE', 'DELETION_PENDING', session))) {
      throw conflict('DELETION_ALREADY_REQUESTED', 'Deletion has already been requested.');
    }
    const scheduledFor = new Date(Date.now() + ACCOUNT_DELETION_GRACE_MS);
    const request = await deletionRepository.insertRequest(
      { userId, scheduledFor, reason },
      session,
    );
    await recordAudit(
      {
        action: 'user.deletion_requested',
        actorUserId: userId,
        entityType: 'user',
        entityId: userId,
        meta,
      },
      session,
    );
    return toView(request);
  });
}

export async function cancelDeletion(userId: string, meta: RequestMeta): Promise<void> {
  await mongoose.connection.transaction(async (session) => {
    if (!(await deletionRepository.cancelPendingRequest(userId, session))) {
      throw notFound('There is no deletion request to cancel.');
    }
    await transitionUserStatus(userId, 'DELETION_PENDING', 'ACTIVE', session);
    await recordAudit(
      {
        action: 'user.deletion_cancelled',
        actorUserId: userId,
        entityType: 'user',
        entityId: userId,
        meta,
      },
      session,
    );
  });
}

async function processNextDueDeletion(): Promise<boolean> {
  return mongoose.connection.transaction(async (session) => {
    const request = await deletionRepository.completeNextDueRequest(session);
    if (!request) return false;
    const userId = request.userId.toString();
    await anonymiseUser(userId, session);
    await deleteAllSessions(userId, session);
    await removeUserMemberships(userId, session);
    await deleteUserNotifications(userId, session);
    await recordAudit({ action: 'user.deleted', entityType: 'user', entityId: userId }, session);
    return true;
  });
}

/** Run by the job runner. Each account is deleted in its own transaction. */
export async function processDueDeletions(): Promise<number> {
  let processed = 0;
  while (await processNextDueDeletion()) processed += 1;
  return processed;
}
