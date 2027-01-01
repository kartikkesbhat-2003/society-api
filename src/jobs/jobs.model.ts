import { model, Schema } from 'mongoose';

interface RecurringJob {
  _id: string;
  runAt: Date;
  lockedUntil: Date;
}

const recurringJobSchema = new Schema<RecurringJob>(
  {
    _id: { type: String, required: true },
    runAt: { type: Date, required: true },
    lockedUntil: { type: Date, required: true },
  },
  { versionKey: false },
);

export const RecurringJobModel = model('RecurringJob', recurringJobSchema, 'recurringJobs');
