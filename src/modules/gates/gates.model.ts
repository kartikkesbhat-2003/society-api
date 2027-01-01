import { model, Schema } from 'mongoose';
import { caseInsensitive } from '../../utils/mongo';
import type { Gate } from './gates.types';

const gateSchema = new Schema<Gate>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);
gateSchema.index({ societyId: 1, name: 1 }, { unique: true, collation: caseInsensitive });

export const GateModel = model('Gate', gateSchema, 'gates');
