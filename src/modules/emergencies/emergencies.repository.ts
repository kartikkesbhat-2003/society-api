import { lookupFlat, lookupOne, toObjectId } from '../../utils/mongo';
import { EmergencyModel } from './emergencies.model';
import type {
  EmergencyAlert,
  EmergencyRow,
  EmergencyStatus,
  EmergencyType,
} from './emergencies.types';

export async function insertAlert(input: {
  societyId: string;
  flatId?: string;
  raisedBy: string;
  type: EmergencyType;
  note?: string;
}): Promise<string> {
  return (await EmergencyModel.create(input))._id.toString();
}

export interface AlertFilter {
  societyId: string;
  flatId?: string | undefined;
  id?: string;
  onlyOpen?: boolean;
  cursor?: string | undefined;
  limit: number;
}

export function findAlerts(filter: AlertFilter): Promise<EmergencyRow[]> {
  const { societyId, flatId, id, onlyOpen, cursor, limit } = filter;
  return EmergencyModel.aggregate<EmergencyRow>([
    {
      $match: {
        societyId: toObjectId(societyId),
        ...(flatId && { flatId: toObjectId(flatId) }),
        ...(onlyOpen && { status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } }),
        ...(id && { _id: toObjectId(id) }),
        ...(cursor && { _id: { $lt: toObjectId(cursor) } }),
      },
    },
    { $sort: { _id: -1 } },
    { $limit: limit },
    ...lookupFlat,
    ...lookupOne('users', 'raisedBy', 'raiser'),
    ...lookupOne('users', 'acknowledged.byUserId', 'acknowledger'),
    ...lookupOne('users', 'resolved.byUserId', 'resolver'),
  ]);
}

export function transitionAlert(input: {
  societyId: string;
  id: string;
  from: EmergencyStatus[];
  to: 'ACKNOWLEDGED' | 'RESOLVED';
  byUserId: string;
}): Promise<EmergencyAlert | null> {
  const { societyId, id, from, to, byUserId } = input;
  const field = to === 'RESOLVED' ? 'resolved' : 'acknowledged';
  return EmergencyModel.findOneAndUpdate(
    { _id: id, societyId, status: { $in: from } },
    { $set: { status: to, [field]: { byUserId, at: new Date() } } },
    { returnDocument: 'after' },
  )
    .lean<EmergencyAlert>()
    .exec();
}
