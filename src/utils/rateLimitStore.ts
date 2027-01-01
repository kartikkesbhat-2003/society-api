import { model, Schema } from 'mongoose';
import { retryOnDuplicateKey } from './mongo';

interface RateLimitRecord {
  _id: string;
  count: number;
  resetAt: Date;
}

const rateLimitSchema = new Schema<RateLimitRecord>(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false },
);
rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitModel = model('RateLimit', rateLimitSchema, 'rateLimits');

/** Atomically counts one hit in a fixed window. Shared by all API instances. */
export async function hitRateLimit(
  key: string,
  windowMs: number,
): Promise<{ count: number; retryAfterSeconds: number }> {
  const now = new Date();
  const isOpen = { $gt: ['$resetAt', now] };
  const increment = () =>
    RateLimitModel.findOneAndUpdate(
      { _id: key },
      [
        {
          $set: {
            count: { $cond: [isOpen, { $add: ['$count', 1] }, 1] },
            resetAt: { $cond: [isOpen, '$resetAt', new Date(now.getTime() + windowMs)] },
          },
        },
      ],
      { upsert: true, returnDocument: 'after', updatePipeline: true },
    )
      .lean()
      .orFail();

  // Two first hits can race to insert the same key; the loser simply retries.
  const record = await retryOnDuplicateKey(increment);
  const remainingMs = record.resetAt.getTime() - now.getTime();
  return { count: record.count, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
}
