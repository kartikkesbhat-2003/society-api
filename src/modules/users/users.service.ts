import { env } from '../../config/env';
import { unauthorized } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import { hasAcceptedCurrentPolicy } from '../consents/consents.service';
import * as usersRepository from './users.repository';
import type { User } from './users.types';
import type { Profile, UpdateProfileBody } from './users.validation';

async function toProfile(user: User): Promise<Profile> {
  const id = user._id.toString();
  return {
    id,
    phone: user.phone,
    name: user.name ?? null,
    email: user.email ?? null,
    isPlatformAdmin: user.isPlatformAdmin,
    status: user.status === 'DELETION_PENDING' ? 'DELETION_PENDING' : 'ACTIVE',
    privacyPolicy: {
      version: env.PRIVACY_POLICY_VERSION,
      url: env.PRIVACY_POLICY_URL,
      accepted: await hasAcceptedCurrentPolicy(id),
    },
  };
}

export async function getProfile(userId: string): Promise<Profile> {
  const user = await usersRepository.findUserById(userId);
  if (!user) throw unauthorized();
  return toProfile(user);
}

export async function updateProfile(
  userId: string,
  body: UpdateProfileBody,
  meta: RequestMeta,
): Promise<Profile> {
  const user = await usersRepository.updateProfile(userId, body);
  if (!user) throw unauthorized();
  await recordAudit({
    action: 'user.profile_updated',
    actorUserId: userId,
    entityType: 'user',
    entityId: userId,
    // Field names only: values are personal data that must stay deletable.
    changes: { fields: Object.keys(body) },
    meta,
  });
  return toProfile(user);
}
