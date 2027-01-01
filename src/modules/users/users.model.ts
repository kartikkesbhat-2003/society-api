import { model, Schema } from 'mongoose';
import { USER_STATUSES, type User } from './users.types';

const userSchema = new Schema<User>(
  {
    phone: { type: String, required: true, unique: true },
    name: { type: String, trim: true },
    email: { type: String, lowercase: true, trim: true },
    isPlatformAdmin: { type: Boolean, required: true, default: false },
    status: { type: String, enum: USER_STATUSES, required: true, default: 'ACTIVE' },
  },
  { timestamps: true },
);

export const UserModel = model('User', userSchema, 'users');
