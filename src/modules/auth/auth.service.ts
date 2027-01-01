import {
  HOUR,
  OTP_MAX_PER_PHONE_PER_HOUR,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  REFRESH_GRACE_MS,
  REFRESH_TOKEN_TTL_MS,
  OTP_LENGTH,
} from '../../config/constants';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { smsProvider } from '../../integrations/sms';
import { AppError, forbidden, notFound, tooManyRequests, unauthorized } from '../../utils/AppError';
import { hmac, randomDigits, randomToken, safeEqual } from '../../utils/crypto';
import { maskPhone } from '../../utils/phone';
import { hitRateLimit } from '../../utils/rateLimitStore';
import type { RequestMeta } from '../../utils/requestMeta';
import { disconnectRoom, rooms } from '../../sockets/events';
import { recordAudit } from '../audit/audit.service';
import * as usersRepository from '../users/users.repository';
import type { User } from '../users/users.types';
import * as authRepository from './auth.repository';
import { signAccessToken, verifyAccessToken } from './auth.tokens';
import type { AuthContext, IssuedTokens, Session, SessionClient } from './auth.types';
import type { SessionView, VerifyOtpBody } from './auth.validation';

const hashOtp = (phone: string, code: string) => hmac(`otp:${phone}:${code}`);
const hashRefreshToken = (token: string) => hmac(`refresh:${token}`);
const refreshExpiry = () => new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
const invalidOtp = () => new AppError(400, 'OTP_INVALID', 'The code is incorrect or has expired.');

async function limitOtpPerPhone(phone: string): Promise<void> {
  const key = hmac(phone);
  const cooldown = await hitRateLimit(`otp-cooldown:${key}`, OTP_RESEND_COOLDOWN_MS);
  if (cooldown.count > 1) throw tooManyRequests(cooldown.retryAfterSeconds);
  const hourly = await hitRateLimit(`otp-hourly:${key}`, HOUR);
  if (hourly.count > OTP_MAX_PER_PHONE_PER_HOUR) throw tooManyRequests(hourly.retryAfterSeconds);
}

/** Behaves identically for known and unknown numbers, so accounts cannot be discovered. */
export async function requestOtp(phone: string) {
  await limitOtpPerPhone(phone);
  const code = randomDigits(OTP_LENGTH);
  await authRepository.replaceChallenge({
    phone,
    codeHash: hashOtp(phone, code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });
  try {
    await smsProvider.sendOtp(phone, code);
  } catch (error) {
    logger.error({ err: error, phone: maskPhone(phone) }, 'OTP could not be sent');
    await authRepository.deleteChallenges(phone);
    throw new AppError(502, 'SMS_FAILED', 'We could not send the code. Please try again shortly.');
  }
  return {
    resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    expiresInSeconds: OTP_TTL_MS / 1000,
    ...(env.SHOW_OTP_ON_SCREEN && { devCode: code }),
  };
}

function assertCanSignIn(user: User): void {
  if (user.status === 'SUSPENDED') {
    throw forbidden('ACCOUNT_SUSPENDED', 'This account is suspended. Contact support.');
  }
  if (user.status === 'DELETED') throw unauthorized();
}

/** Residents may sign up. Guard and admin accounts must be created for them first. */
async function resolveUser(phone: string, client: SessionClient): Promise<User> {
  if (client === 'RESIDENT') return usersRepository.findOrCreateUserByPhone(phone);
  const user = await usersRepository.findUserByPhone(phone);
  if (!user) {
    throw forbidden('NOT_REGISTERED', 'This number is not registered. Contact your administrator.');
  }
  return user;
}

export async function verifyOtp(body: VerifyOtpBody, meta: RequestMeta): Promise<IssuedTokens> {
  const { phone, code, client, deviceName } = body;
  const challenge = await authRepository.countChallengeAttempt(phone);
  if (!challenge || !safeEqual(challenge.codeHash, hashOtp(phone, code))) throw invalidOtp();
  if (!(await authRepository.consumeChallenge(challenge._id.toString()))) throw invalidOtp();

  const user = await resolveUser(phone, client);
  assertCanSignIn(user);

  const userId = user._id.toString();
  const refreshToken = randomToken();
  const sessionId = await authRepository.insertSession({
    userId,
    client,
    deviceName,
    tokenHash: hashRefreshToken(refreshToken),
    expiresAt: refreshExpiry(),
  });
  await recordAudit({
    action: 'auth.login',
    actorUserId: userId,
    entityType: 'session',
    entityId: sessionId,
    changes: { client },
    meta,
  });
  return { ...signAccessToken(userId, sessionId), refreshToken };
}

function rotate(currentHash: string, nextToken: string): Promise<Session | null> {
  return authRepository.rotateSessionToken({
    currentHash,
    nextHash: hashRefreshToken(nextToken),
    expiresAt: refreshExpiry(),
  });
}

/**
 * Handles a token that was already rotated. The most recent one is accepted briefly, because a
 * dropped connection can lose the response. Anything else means the token was copied.
 */
async function recoverOrRevoke(
  presentedHash: string,
  nextToken: string,
  meta: RequestMeta,
): Promise<Session | null> {
  const session = await authRepository.findSessionByPreviousToken(presentedHash);
  if (!session) return null;

  const isLatest = session.previousTokenHashes.at(-1) === presentedHash;
  const isRecent = Date.now() - session.rotatedAt.getTime() < REFRESH_GRACE_MS;
  if (isLatest && isRecent) return rotate(session.tokenHash, nextToken);

  const userId = session.userId.toString();
  const sessionId = session._id.toString();
  await authRepository.revokeSession(sessionId, userId);
  disconnectRoom(rooms.session(sessionId));
  logger.warn({ userId, sessionId }, 'Refresh token reuse detected; session revoked');
  await recordAudit({
    action: 'auth.refresh_reuse_detected',
    entityType: 'session',
    entityId: sessionId,
    meta,
  });
  return null;
}

export async function refresh(
  refreshToken: string,
  transport: 'body' | 'cookie',
  meta: RequestMeta,
): Promise<IssuedTokens> {
  const nextToken = randomToken();
  const presentedHash = hashRefreshToken(refreshToken);
  const session =
    (await rotate(presentedHash, nextToken)) ??
    (await recoverOrRevoke(presentedHash, nextToken, meta));
  if (!session) throw unauthorized('SESSION_EXPIRED');

  const userId = session.userId.toString();
  const sessionId = session._id.toString();
  // A dashboard token presented outside its cookie has been extracted from the browser.
  if ((session.client === 'DASHBOARD') !== (transport === 'cookie')) {
    await authRepository.revokeSession(sessionId, userId);
    disconnectRoom(rooms.session(sessionId));
    throw unauthorized('SESSION_EXPIRED');
  }
  const user = await usersRepository.findUserById(userId);
  if (!user) throw unauthorized('SESSION_EXPIRED');
  assertCanSignIn(user);
  return { ...signAccessToken(userId, sessionId), refreshToken: nextToken };
}

/** Checked on every request, so logout and suspension take effect immediately. */
export async function authenticateAccessToken(token: string): Promise<AuthContext> {
  const { userId, sessionId } = verifyAccessToken(token);
  const [session, user] = await Promise.all([
    authRepository.findActiveSession(sessionId),
    usersRepository.findUserById(userId),
  ]);
  if (!session || !user || session.userId.toString() !== userId) {
    throw unauthorized('SESSION_EXPIRED');
  }
  assertCanSignIn(user);
  return { userId, sessionId, client: session.client, isPlatformAdmin: user.isPlatformAdmin };
}

export async function listSessions(auth: AuthContext): Promise<SessionView[]> {
  const sessions = await authRepository.listActiveSessions(auth.userId);
  return sessions.map((session) => ({
    id: session._id.toString(),
    client: session.client,
    deviceName: session.deviceName,
    signedInAt: session.createdAt.toISOString(),
    lastActiveAt: session.rotatedAt.toISOString(),
    isCurrent: session._id.toString() === auth.sessionId,
  }));
}

export async function endSession(
  auth: AuthContext,
  sessionId: string,
  meta: RequestMeta,
): Promise<void> {
  if (!(await authRepository.revokeSession(sessionId, auth.userId))) {
    throw notFound('This session has already ended.');
  }
  disconnectRoom(rooms.session(sessionId));
  await recordAudit({
    action: sessionId === auth.sessionId ? 'auth.logout' : 'auth.session_revoked',
    actorUserId: auth.userId,
    entityType: 'session',
    entityId: sessionId,
    meta,
  });
}

export async function endAllSessions(auth: AuthContext, meta: RequestMeta): Promise<void> {
  await authRepository.revokeAllSessions(auth.userId);
  disconnectRoom(rooms.user(auth.userId));
  await recordAudit({
    action: 'auth.all_sessions_revoked',
    actorUserId: auth.userId,
    entityType: 'user',
    entityId: auth.userId,
    meta,
  });
}
