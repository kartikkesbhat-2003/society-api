import type { Types } from 'mongoose';

export interface Tower {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  name: string;
}
