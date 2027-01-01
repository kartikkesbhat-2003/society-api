import { Types } from 'mongoose';
import { MINUTE, PASSCODE_LENGTH } from '../../config/constants';
import { conflict, notFound, tooManyRequests } from '../../utils/AppError';
import { decrypt, encrypt, hmac, randomDigits } from '../../utils/crypto';
import { isDuplicateKey, toFlatRef, transact } from '../../utils/mongo';
import { hitRateLimit } from '../../utils/rateLimitStore';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage, type CursorQuery } from '../../utils/validation';
import { recordAudit } from '../audit/audit.service';
import { findRecipients, isActiveMembership } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import { findVisitIdByKey, insertVisit } from '../visits/visits.repository';
import { emitVisit, getVisit, requireGate, type GuardAction } from '../visits/visits.service';
import type { VisitView } from '../visits/visits.validation';
import * as passcodesRepository from './passcodes.repository';
import type { Passcode } from './passcodes.types';
import type {
  CreatePasscodeBody,
  PasscodeEntryBody,
  PasscodeView,
  VerifiedPasscode,
} from './passcodes.validation';

const MAX_ACTIVE_PER_FLAT = 20;
const CODE_ATTEMPTS = 5;
/** Slow enough that guessing a 6-digit code is hopeless, fast enough for a busy gate. */
const CHECKS_PER_MINUTE = { guard: 10, society: 60 };

type FlatContext = MembershipContext & { flatId: string };

const hashCode = (societyId: string, code: string) => hmac(`passcode:${societyId}:${code}`);
const invalidCode = () =>
  notFound('This passcode is not valid. It may be wrong, expired, or already used.');

function toView(passcode: Passcode): PasscodeView {
  const { status, usedEntries, maxEntries, validUntil } = passcode;
  const current = () => {
    if (status !== 'ACTIVE') return status;
    if (validUntil <= new Date()) return 'EXPIRED';
    return usedEntries >= maxEntries ? 'USED' : 'ACTIVE';
  };
  return {
    id: passcode._id.toString(),
    code: decrypt(passcode.codeEncrypted),
    guestName: passcode.guestName,
    validFrom: passcode.validFrom.toISOString(),
    validUntil: validUntil.toISOString(),
    maxEntries,
    usedEntries,
    status: current(),
  };
}

/** Another active passcode may already use the same digits, so a clash simply tries new ones. */
async function insertWithUniqueCode(ctx: FlatContext, body: CreatePasscodeBody): Promise<Passcode> {
  const { societyId, flatId, membershipId } = ctx;
  for (let attempt = 1; ; attempt += 1) {
    const code = randomDigits(PASSCODE_LENGTH);
    try {
      return await passcodesRepository.insertPasscode({
        ...body,
        societyId,
        flatId,
        createdBy: membershipId,
        codeHash: hashCode(societyId, code),
        codeEncrypted: encrypt(code),
      });
    } catch (error) {
      if (!isDuplicateKey(error) || attempt === CODE_ATTEMPTS) throw error;
    }
  }
}

export async function createPasscode(
  ctx: FlatContext,
  body: CreatePasscodeBody,
  meta: RequestMeta,
): Promise<PasscodeView> {
  const { societyId, flatId } = ctx;
  if ((await passcodesRepository.countActivePasscodes(societyId, flatId)) >= MAX_ACTIVE_PER_FLAT) {
    throw conflict('TOO_MANY_PASSCODES', 'Cancel a passcode you no longer need first.');
  }
  const passcode = await insertWithUniqueCode(ctx, body);
  await recordAudit({
    action: 'passcode.created',
    actorUserId: ctx.userId,
    societyId,
    entityType: 'passcode',
    entityId: passcode._id.toString(),
    changes: { flatId, validUntil: body.validUntil, maxEntries: body.maxEntries },
    meta,
  });
  return toView(passcode);
}

export async function listPasscodes(
  ctx: FlatContext,
  query: CursorQuery,
): Promise<CursorPage<PasscodeView>> {
  const rows = await passcodesRepository.findPasscodes(ctx.societyId, ctx.flatId, {
    ...query,
    limit: query.limit + 1,
  });
  return toCursorPage(rows, query.limit, toView);
}

export async function revokePasscode(
  ctx: FlatContext,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  if (!(await passcodesRepository.revokePasscode(ctx.societyId, ctx.flatId, id))) {
    throw notFound('This passcode is no longer active.');
  }
  await recordAudit({
    action: 'passcode.revoked',
    actorUserId: ctx.userId,
    societyId: ctx.societyId,
    entityType: 'passcode',
    entityId: id,
    meta,
  });
}

async function limitChecks({ societyId, membershipId }: MembershipContext): Promise<void> {
  const [guard, society] = await Promise.all([
    hitRateLimit(`passcode:guard:${membershipId}`, MINUTE),
    hitRateLimit(`passcode:society:${societyId}`, MINUTE),
  ]);
  if (guard.count > CHECKS_PER_MINUTE.guard) throw tooManyRequests(guard.retryAfterSeconds);
  if (society.count > CHECKS_PER_MINUTE.society) throw tooManyRequests(society.retryAfterSeconds);
}

/** Checks a code without using it, so the guard can compare the name first. */
export async function verifyPasscode(
  ctx: MembershipContext,
  code: string,
): Promise<VerifiedPasscode> {
  await limitChecks(ctx);
  const codeHash = hashCode(ctx.societyId, code);
  const passcode = await passcodesRepository.findUsablePasscode(ctx.societyId, codeHash);
  if (!passcode) throw invalidCode();
  // Someone who has moved out must not be able to let people in.
  if (!(await isActiveMembership(ctx.societyId, passcode.createdBy.toString()))) {
    throw invalidCode();
  }
  return {
    id: passcode._id.toString(),
    guestName: passcode.guestName,
    flat: toFlatRef(passcode),
    validUntil: passcode.validUntil.toISOString(),
    entriesLeft: passcode.maxEntries - passcode.usedEntries,
  };
}

/** Uses one entry of the code and records the visitor as inside. */
export async function enterWithPasscode(
  ctx: MembershipContext,
  id: string,
  { vehicleNumber }: PasscodeEntryBody,
  { sessionId, idempotencyKey }: GuardAction,
): Promise<VisitView> {
  const { societyId, membershipId } = ctx;
  const gateId = await requireGate(ctx, sessionId);
  const repeated = await findVisitIdByKey(societyId, membershipId, idempotencyKey);
  if (repeated) return getVisit(ctx, repeated);

  const visitId = new Types.ObjectId();
  const now = new Date();
  const passcode = await transact(
    async (session) => {
      const used = await passcodesRepository.consumeEntry(societyId, id, session);
      if (!used) throw invalidCode();
      const createdBy = used.createdBy.toString();
      if (!(await isActiveMembership(societyId, createdBy))) throw invalidCode();
      await insertVisit(
        {
          id: visitId.toString(),
          societyId,
          flatId: used.flatId.toString(),
          gateId,
          type: 'GUEST',
          name: used.guestName,
          vehicleNumber,
          createdBy: membershipId,
          idempotencyKey,
          status: 'INSIDE',
          entryAt: now,
          passcodeId: id,
          decision: { byMembershipId: createdBy, via: 'PASSCODE', at: now },
        },
        session,
      );
      return used;
    },
    conflict('ENTRY_IN_PROGRESS', 'This entry is already being saved.'),
  );

  const { flatId, guestName } = passcode;
  emitVisit('visit.created', { _id: visitId, societyId: passcode.societyId, flatId });
  await notify({
    societyId,
    recipients: await findRecipients(societyId, { role: 'RESIDENT', flatId: flatId.toString() }),
    type: 'GUEST_ARRIVED',
    title: `${guestName} has arrived`,
    body: 'They came in with a passcode.',
    entityId: visitId.toString(),
    pushTtlMs: 60 * MINUTE,
  });
  return getVisit(ctx, visitId.toString());
}

export const expirePasscodes = () => passcodesRepository.expirePasscodes();
