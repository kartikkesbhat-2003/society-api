import { model, Schema } from 'mongoose';
import { caseInsensitive } from '../../utils/mongo';
import { CHARGE_METHODS, type ChargeHead } from './chargeHeads.types';

const chargeHeadSchema = new Schema<ChargeHead>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    method: { type: String, enum: CHARGE_METHODS, required: true },
    amountPaise: { type: Number, required: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);
chargeHeadSchema.index({ societyId: 1, name: 1 }, { unique: true, collation: caseInsensitive });

export const ChargeHeadModel = model('ChargeHead', chargeHeadSchema, 'chargeHeads');
