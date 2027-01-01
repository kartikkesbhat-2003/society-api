import type { Types } from 'mongoose';
import type { ResidentType } from '../memberships/memberships.types';

export const IMPORT_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED'] as const;

export interface ImportRow {
  line: number;
  name: string;
  phone: string;
  tower: string;
  flat: string;
  residentType: ResidentType;
}

export interface ImportError {
  line: number;
  message: string;
}

export interface ImportJob {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: (typeof IMPORT_STATUSES)[number];
  totalRows: number;
  /** Valid rows still to be saved. Removed as they are processed, because they are personal data. */
  rows: ImportRow[];
  successRows: number;
  rowErrors: ImportError[];
  createdAt: Date;
}
