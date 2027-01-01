import { model, Schema } from 'mongoose';
import { IMPORT_STATUSES, type ImportJob } from './imports.types';

const importJobSchema = new Schema<ImportJob>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: IMPORT_STATUSES, required: true, default: 'PENDING' },
    totalRows: { type: Number, required: true },
    rows: [
      {
        _id: false,
        line: Number,
        name: String,
        phone: String,
        tower: String,
        flat: String,
        residentType: String,
      },
    ],
    successRows: { type: Number, required: true, default: 0 },
    rowErrors: [{ _id: false, line: Number, message: String }],
  },
  { timestamps: true },
);
importJobSchema.index({ societyId: 1, createdAt: -1 });
importJobSchema.index({ status: 1, createdAt: 1 });

export const ImportJobModel = model('ImportJob', importJobSchema, 'importJobs');
