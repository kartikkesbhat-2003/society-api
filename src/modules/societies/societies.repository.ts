import type { ClientSession } from 'mongoose';
import { containsText } from '../../utils/mongo';
import type { Page } from '../../utils/response';
import type { PageQuery } from '../../utils/validation';
import { SocietyModel } from './societies.model';
import type { Society, SocietyStatus } from './societies.types';
import type { CreateSocietyBody, UpdateSocietyBody } from './societies.validation';

export function findSocietyById(id: string): Promise<Society | null> {
  return SocietyModel.findById(id).lean<Society>().exec();
}

export async function getTimeZone(id: string): Promise<string> {
  return (await findSocietyById(id))?.timezone ?? 'UTC';
}

export function findActiveSocietyByCode(code: string): Promise<Society | null> {
  return SocietyModel.findOne({ code, status: 'ACTIVE' }).lean<Society>().exec();
}

export async function insertSociety(input: CreateSocietyBody & { code: string }): Promise<Society> {
  return (await SocietyModel.create(input)).toObject<Society>();
}

export function updateSociety(id: string, body: UpdateSocietyBody): Promise<Society | null> {
  const { name, address } = body;
  return SocietyModel.findByIdAndUpdate(
    id,
    { $set: { ...(name && { name }), ...(address && { address }) } },
    { returnDocument: 'after' },
  )
    .lean<Society>()
    .exec();
}

export async function setSocietyStatus(
  id: string,
  status: SocietyStatus,
  session: ClientSession,
): Promise<boolean> {
  const result = await SocietyModel.updateOne(
    { _id: id, status: { $ne: status } },
    { $set: { status } },
    { session },
  );
  return result.modifiedCount === 1;
}

export async function findSocieties({ page, limit, search }: PageQuery): Promise<Page<Society>> {
  const text = search && containsText(search);
  const filter = text ? { $or: [{ name: text }, { code: text }, { 'address.city': text }] } : {};
  const [items, total] = await Promise.all([
    SocietyModel.find(filter)
      .sort({ _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<Society[]>()
      .exec(),
    SocietyModel.countDocuments(filter),
  ]);
  return { items, total };
}

export function countSocieties(status: SocietyStatus): Promise<number> {
  return SocietyModel.countDocuments({ status }).exec();
}
