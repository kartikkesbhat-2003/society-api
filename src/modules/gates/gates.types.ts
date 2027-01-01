import type { Types } from 'mongoose';

export interface Gate {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  name: string;
  isActive: boolean;
}
