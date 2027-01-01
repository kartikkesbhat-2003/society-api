import type { ClientSession } from 'mongoose';
import { retryOnDuplicateKey } from '../../utils/mongo';
import { UserModel } from './users.model';
import type { ProfileUpdate, User, UserStatus } from './users.types';

export function findUserById(id: string): Promise<User | null> {
  return UserModel.findById(id).lean<User>().exec();
}

export function findUserByPhone(phone: string): Promise<User | null> {
  return UserModel.findOne({ phone }).lean<User>().exec();
}

export function findUsersByIds(ids: string[]): Promise<User[]> {
  return UserModel.find({ _id: { $in: ids } })
    .lean<User[]>()
    .exec();
}

export function findOrCreateUserByPhone(phone: string): Promise<User> {
  return retryOnDuplicateKey(() =>
    UserModel.findOneAndUpdate(
      { phone },
      { $setOnInsert: { phone } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    )
      .lean<User>()
      .orFail()
      .exec(),
  );
}

/** People own their profile, so a name given by someone else only fills a blank. */
export async function setNameIfMissing(id: string, name: string): Promise<void> {
  await UserModel.updateOne({ _id: id, name: { $exists: false } }, { $set: { name } });
}

export function updateProfile(id: string, { name, email }: ProfileUpdate): Promise<User | null> {
  return UserModel.findByIdAndUpdate(
    id,
    {
      $set: { ...(name !== undefined && { name }), ...(email && { email }) },
      ...(email === null && { $unset: { email: 1 } }),
    },
    { returnDocument: 'after', runValidators: true },
  )
    .lean<User>()
    .exec();
}

/** Moves a user between statuses only if they are still in the expected one. */
export async function transitionUserStatus(
  id: string,
  from: UserStatus,
  to: UserStatus,
  session: ClientSession,
): Promise<boolean> {
  const result = await UserModel.updateOne(
    { _id: id, status: from },
    { $set: { status: to } },
    { session },
  );
  return result.modifiedCount === 1;
}

/** Removes personal data but keeps the record that historical entries refer to. */
export async function anonymiseUser(id: string, session: ClientSession): Promise<void> {
  await UserModel.updateOne(
    { _id: id },
    {
      $set: { phone: `deleted:${id}`, status: 'DELETED', isPlatformAdmin: false },
      $unset: { name: 1, email: 1 },
    },
    { session },
  );
}
