import { model, Schema } from 'mongoose';
import { SOCIETY_STATUSES, type Address, type Society } from './societies.types';

const addressSchema = new Schema<Address>(
  {
    line: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, required: true },
    pincode: { type: String, required: true },
  },
  { _id: false },
);

const societySchema = new Schema<Society>(
  {
    name: { type: String, required: true },
    code: { type: String, required: true, unique: true },
    address: { type: addressSchema, required: true },
    timezone: { type: String, required: true, default: 'Asia/Kolkata' },
    status: { type: String, enum: SOCIETY_STATUSES, required: true, default: 'ACTIVE' },
  },
  { timestamps: true },
);
societySchema.index({ status: 1 });

export const SocietyModel = model('Society', societySchema, 'societies');
