import type { Types } from 'mongoose';

export interface Flat {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  towerId: Types.ObjectId;
  number: string;
  floor: number;
  areaSqft?: number;
}
