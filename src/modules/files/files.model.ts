import { model, Schema } from 'mongoose';
import { FILE_PURPOSES, type StoredFile } from './files.types';

const fileSchema = new Schema<StoredFile>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    ownerUserId: { type: Schema.Types.ObjectId, required: true },
    purpose: { type: String, enum: FILE_PURPOSES, required: true },
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    name: { type: String },
    size: { type: Number, required: true },
    linkedTo: { type: Schema.Types.ObjectId },
    deleteAfter: { type: Date },
  },
  { timestamps: true },
);
fileSchema.index({ deleteAfter: 1 });

export const FileModel = model('File', fileSchema, 'files');
