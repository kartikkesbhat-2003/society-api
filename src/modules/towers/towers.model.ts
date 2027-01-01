import { model, Schema } from 'mongoose';
import { caseInsensitive } from '../../utils/mongo';
import type { Tower } from './towers.types';

const towerSchema = new Schema<Tower>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
  },
  { timestamps: true },
);
towerSchema.index({ societyId: 1, name: 1 }, { unique: true, collation: caseInsensitive });

export const TowerModel = model('Tower', towerSchema, 'towers');
