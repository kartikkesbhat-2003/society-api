import { Types } from 'mongoose';
import {
  VISIT_APPROVAL_TTL_MS,
  VISIT_CALL_PROMPT_MS,
  VISIT_REQUEST_TTL_MS,
  VISITOR_PHOTO_TTL_MS,
} from '../../config/constants';
import { emit, rooms } from '../../sockets/events';
import { AppError, conflict, notFound } from '../../utils/AppError';
import { isDuplicateKey, toFlatRef, transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import type { CursorPage } from '../../utils/validation';
import { recordAudit } from '../audit/audit.service';
import { linkFile } from '../files/files.repository';
import { createFileUrl } from '../files/files.service';
import { getMyGate } from '../guards/guards.service';
import { findMembers, findRecipients } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import * as visitsRepository from './visits.repository';
import type { Visit, VisitDecision, VisitRow, VisitType } from './visits.types';
import {
  FINISHED_STATUSES,
  type ContactView,
  type CreateVisitBody,
  type VisitQuery,
  type VisitView,
} from './visits.validation';

const TYPE_LABELS: Record<VisitType, string> = {
  GUEST: 'Guest',
  DELIVERY: 'Delivery',
  CAB: 'Cab',
  SERVICE: 'Service',
};
const DECISION_TEXT: Record<VisitDecision, string> = {
  APPROVED: 'approved',
  REJECTED: 'rejected',
  LEAVE_AT_GATE: 'left at the gate',
};
const visitNotFound = () => notFound('Visitor not found.');
const toIso = (date: Date | undefined) => date?.toISOString() ?? null;

export async function toVisitView(row: VisitRow): Promise<VisitView> {
  const { decision } = row;
  return {
    id: row._id.toString(),
    type: row.type,
    status: row.status,
    name: row.name,
    phone: row.phone ?? null,
    vehicleNumber: row.vehicleNumber ?? null,
    photoUrl: row.photoKey ? await createFileUrl(row.photoKey) : null,
    flat: toFlatRef(row),
    gateName: row.gate?.name ?? null,
    decision: decision
      ? { via: decision.via, byName: row.decider?.name ?? null, at: decision.at.toISOString() }
      : null,
    callPromptAt: toIso(row.callPromptAt),
    expiresAt: toIso(row.expiresAt),
    entryAt: toIso(row.entryAt),
    exitAt: toIso(row.exitAt),
    collectedAt: toIso(row.collectedAt),
    createdAt: row.createdAt.toISOString(),
  };
}

const audiences = (societyId: string, flatId: string) => [
  rooms.flat(flatId),
  rooms.guards(societyId),
  rooms.admins(societyId),
];

export function emitVisit(
  event: 'visit.created' | 'visit.updated',
  { _id, societyId, flatId }: Pick<Visit, '_id' | 'societyId' | 'flatId'>,
): void {
  emit(audiences(societyId.toString(), flatId.toString()), event, { visitId: _id.toString() });
}

export async function getVisit(ctx: MembershipContext, id: string): Promise<VisitView> {
  const visit = await visitsRepository.findVisit(ctx.societyId, id, ctx.flatId);
  if (!visit) throw visitNotFound();
  return toVisitView(visit);
}

export async function listVisits(
  ctx: MembershipContext,
  { cursor, limit, ...filter }: VisitQuery,
): Promise<CursorPage<VisitView>> {
  // A resident's own flat always replaces the requested one.
  const scope = { ...filter, societyId: ctx.societyId, ...(ctx.flatId && { flatId: ctx.flatId }) };
  const rows = await visitsRepository.findVisits(scope, { cursor, limit: limit + 1 });
  const items = await Promise.all(rows.slice(0, limit).map(toVisitView));
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}

export async function requireGate(ctx: MembershipContext, sessionId: string): Promise<string> {
  const gate = await getMyGate(ctx, sessionId);
  if (!gate) throw conflict('GATE_REQUIRED', 'Choose the gate you are working at first.');
  return gate.id;
}

export interface GuardAction {
  sessionId: string;
  idempotencyKey: string;
}

export async function createVisit(
  ctx: MembershipContext,
  { photoFileId, ...body }: CreateVisitBody,
  { sessionId, idempotencyKey }: GuardAction,
): Promise<VisitView> {
  const { societyId, userId, membershipId } = ctx;
  const { flatId } = body;
  const [gateId, residents] = await Promise.all([
    requireGate(ctx, sessionId),
    findRecipients(societyId, { role: 'RESIDENT', flatId }),
  ]);
  if (residents.length === 0) {
    throw conflict('FLAT_EMPTY', 'No resident of this flat uses the app. Ask the society office.');
  }

  const id = new Types.ObjectId().toString();
  const now = Date.now();
  try {
    await transact(async (session) => {
      const photo =
        photoFileId &&
        (await linkFile(
          {
            id: photoFileId,
            societyId,
            ownerUserId: userId,
            purpose: 'VISITOR_PHOTO',
            linkedTo: id,
            deleteAfter: new Date(now + VISITOR_PHOTO_TTL_MS),
          },
          session,
        ));
      const visit = {
        ...body,
        id,
        societyId,
        gateId,
        idempotencyKey,
        createdBy: membershipId,
        status: 'PENDING' as const,
        callPromptAt: new Date(now + VISIT_CALL_PROMPT_MS),
        expiresAt: new Date(now + VISIT_REQUEST_TTL_MS),
        ...(photo && { photoKey: photo.storageKey }),
      };
      await visitsRepository.insertVisit(visit, session);
      // Checked after the insert, because a repeated request finds its photo already used.
      if (photoFileId && !photo) throw notFound('Photo not found. Take it again.');
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const existing = await visitsRepository.findVisitIdByKey(
      societyId,
      membershipId,
      idempotencyKey,
    );
    if (!existing) throw error;
    return getVisit(ctx, existing);
  }

  const visit = await getVisit(ctx, id);
  emit(audiences(societyId, flatId), 'visit.created', { visitId: id });
  await notify({
    societyId,
    recipients: residents,
    type: 'VISIT_REQUEST',
    title: `${TYPE_LABELS[visit.type]} at ${visit.gateName ?? 'the gate'}`,
    body: `${visit.name} is waiting for your approval.`,
    entityId: id,
    pushTtlMs: VISIT_REQUEST_TTL_MS,
  });
  return visit;
}

/** Explains why a decision was refused, naming whoever answered first. */
async function refuseDecision(
  ctx: MembershipContext,
  id: string,
  decision: VisitDecision,
): Promise<never> {
  const visit = await getVisit(ctx, id);
  const isExpired =
    visit.status === 'EXPIRED' ||
    (visit.status === 'PENDING' &&
      visit.expiresAt !== null &&
      visit.expiresAt <= new Date().toISOString());
  if (isExpired) throw conflict('VISIT_EXPIRED', 'This request has expired.');
  if (visit.status === 'CANCELLED') {
    throw conflict('VISIT_CANCELLED', 'The guard cancelled this request.');
  }
  if (visit.status === 'PENDING' && decision === 'LEAVE_AT_GATE') {
    throw new AppError(400, 'NOT_A_DELIVERY', 'Only a delivery can be left at the gate.');
  }
  const who = visit.decision?.byName ?? 'Someone else';
  throw conflict('VISIT_ALREADY_DECIDED', `${who} has already answered this request.`);
}

/** Records an answer. Only the first one counts. */
async function decide(
  ctx: MembershipContext,
  id: string,
  decision: VisitDecision,
  via: 'APP' | 'PHONE_CALL',
): Promise<Visit> {
  const now = new Date();
  const visit = await visitsRepository.transitionVisit({
    id,
    societyId: ctx.societyId,
    flatId: ctx.flatId,
    from: ['PENDING'],
    to: decision,
    mustBeValid: true,
    ...(decision === 'LEAVE_AT_GATE' && { type: 'DELIVERY' }),
    set: {
      decision: { byMembershipId: ctx.membershipId, via, at: now },
      expiresAt: new Date(now.getTime() + VISIT_APPROVAL_TTL_MS),
    },
  });
  if (!visit) return refuseDecision(ctx, id, decision);
  emitVisit('visit.updated', visit);
  return visit;
}

export async function decideInApp(
  ctx: MembershipContext,
  id: string,
  decision: VisitDecision,
): Promise<VisitView> {
  const visit = await decide(ctx, id, decision, 'APP');
  const guards = await findRecipients(ctx.societyId, { role: 'GUARD' });
  await notify({
    societyId: ctx.societyId,
    recipients: guards.filter((guard) => guard.membershipId === visit.createdBy.toString()),
    type: 'VISIT_DECIDED',
    title: `${visit.name}: ${DECISION_TEXT[decision]}`,
    body: 'The resident has answered.',
    entityId: id,
    pushTtlMs: VISIT_REQUEST_TTL_MS,
  });
  return getVisit(ctx, id);
}

/** Used when the resident answers on a phone call. The flat is told, so a mistake is noticed. */
export async function decideByPhone(
  ctx: MembershipContext,
  id: string,
  decision: VisitDecision,
  meta: RequestMeta,
): Promise<VisitView> {
  const visit = await decide(ctx, id, decision, 'PHONE_CALL');
  await recordAudit({
    action: 'visit.phone_decision',
    actorUserId: ctx.userId,
    societyId: ctx.societyId,
    entityType: 'visit',
    entityId: id,
    changes: { decision },
    meta,
  });
  const flatId = visit.flatId.toString();
  await notify({
    societyId: ctx.societyId,
    recipients: await findRecipients(ctx.societyId, { role: 'RESIDENT', flatId }),
    type: 'VISIT_DECIDED',
    title: `${visit.name}: ${DECISION_TEXT[decision]}`,
    body: 'The guard recorded this answer from a phone call.',
    entityId: id,
  });
  return getVisit(ctx, id);
}

/** Returns numbers to call. Every use is recorded, because guards do not see them otherwise. */
export async function revealContacts(
  ctx: MembershipContext,
  id: string,
  meta: RequestMeta,
): Promise<ContactView[]> {
  const visit = await visitsRepository.findVisit(ctx.societyId, id);
  if (!visit) throw visitNotFound();
  if (FINISHED_STATUSES.includes(visit.status)) {
    throw conflict('VISIT_FINISHED', 'This visit is over.');
  }
  const flatId = visit.flatId.toString();
  await recordAudit({
    action: 'visit.contact_revealed',
    actorUserId: ctx.userId,
    societyId: ctx.societyId,
    entityType: 'visit',
    entityId: id,
    changes: { flatId },
    meta,
  });
  const page = { page: 1, limit: 20 };
  const scope = { societyId: ctx.societyId, flatId, role: 'RESIDENT', status: 'ACTIVE' } as const;
  const { items } = await findMembers({ ...scope, ...page });
  return items.map(({ user }) => ({ name: user.name ?? null, phone: user.phone }));
}

const MOVES = {
  entry: { from: ['APPROVED'], to: 'INSIDE', stamp: 'entryAt' },
  exit: { from: ['INSIDE'], to: 'EXITED', stamp: 'exitAt' },
  collected: { from: ['LEAVE_AT_GATE'], to: 'COLLECTED', stamp: 'collectedAt' },
  cancel: { from: ['PENDING', 'APPROVED'], to: 'CANCELLED', stamp: null },
} as const;
export type VisitMove = keyof typeof MOVES;

export async function moveVisit(
  ctx: MembershipContext,
  id: string,
  move: VisitMove,
): Promise<VisitView> {
  const { from, to, stamp } = MOVES[move];
  const visit = await visitsRepository.transitionVisit({
    id,
    societyId: ctx.societyId,
    from: [...from],
    to,
    mustBeValid: move === 'entry',
    ...(stamp && { set: { [stamp]: new Date() } }),
  });
  if (visit) emitVisit('visit.updated', visit);
  const view = await getVisit(ctx, id);
  // A repeated tap finds the visit already moved, which is what the guard wanted.
  if (view.status !== to) {
    throw conflict('VISIT_NOT_READY', 'This visit has changed. Check its status.');
  }
  return view;
}

/** Run by the job runner every few seconds. */
export async function processVisitTimers(): Promise<void> {
  for (let visit = await visitsRepository.claimCallPrompt(); visit;) {
    const societyId = visit.societyId.toString();
    const visitId = visit._id.toString();
    const createdBy = visit.createdBy.toString();
    emit([rooms.guards(societyId)], 'visit.callPrompt', { visitId });
    const guards = await findRecipients(societyId, { role: 'GUARD' });
    await notify({
      societyId,
      recipients: guards.filter((guard) => guard.membershipId === createdBy),
      type: 'VISIT_NO_RESPONSE',
      title: `No answer for ${visit.name}`,
      body: 'Call the resident.',
      entityId: visitId,
      pushTtlMs: VISIT_REQUEST_TTL_MS,
    });
    visit = await visitsRepository.claimCallPrompt();
  }
  for (let visit = await visitsRepository.expireNextVisit(); visit;) {
    emitVisit('visit.updated', visit);
    visit = await visitsRepository.expireNextVisit();
  }
}
