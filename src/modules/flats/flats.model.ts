import { model, Schema } from 'mongoose';
import { caseInsensitive } from '../../utils/mongo';
import type { Flat } from './flats.types';

const flatSchema = new Schema<Flat>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    towerId: { type: Schema.Types.ObjectId, required: true },
    number: { type: String, required: true },
    floor: { type: Number, required: true },
    areaSqft: { type: Number },
  },
  { timestamps: true },
);
flatSchema.index(
  { societyId: 1, towerId: 1, number: 1 },
  { unique: true, collation: caseInsensitive },
);

export const FlatModel = model('Flat', flatSchema, 'flats');
