import { z } from 'zod';
import { MINUTE, PASSCODE_LENGTH, PASSCODE_MAX_VALIDITY_MS } from '../../config/constants';
import { flatRefSchema, personNameSchema } from '../../utils/validation';
import { vehicleNumberSchema } from '../visits/visits.validation';
import { PASSCODE_STATUSES } from './passcodes.types';

const dateSchema = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .meta({ type: 'string', format: 'date-time' });

export const createPasscodeSchema = z
  .object({
    guestName: personNameSchema,
    validFrom: dateSchema,
    validUntil: dateSchema,
    maxEntries: z.number().int().min(1).max(20),
  })
  .superRefine(({ validFrom, validUntil }, ctx) => {
    const fail = (message: string) => {
      ctx.addIssue({ code: 'custom', path: ['validUntil'], message });
    };
    if (validUntil <= validFrom || validUntil.getTime() < Date.now() + MINUTE) {
      fail('Choose a later end time');
    }
    if (validUntil.getTime() > Date.now() + PASSCODE_MAX_VALIDITY_MS + MINUTE) {
      fail('A passcode can be valid for at most 30 days');
    }
  });
export type CreatePasscodeBody = z.output<typeof createPasscodeSchema>;

export const verifyPasscodeSchema = z.object({
  code: z.string().regex(new RegExp(`^\\d{${PASSCODE_LENGTH}}$`), 'Enter the 6 digits'),
});
export type VerifyPasscodeBody = z.output<typeof verifyPasscodeSchema>;

export const passcodeEntrySchema = z.object({ vehicleNumber: vehicleNumberSchema.optional() });
export type PasscodeEntryBody = z.output<typeof passcodeEntrySchema>;

export const passcodeSchema = z.object({
  id: z.string(),
  code: z.string(),
  guestName: z.string(),
  validFrom: z.iso.datetime(),
  validUntil: z.iso.datetime(),
  maxEntries: z.number().int(),
  usedEntries: z.number().int(),
  status: z.enum([...PASSCODE_STATUSES, 'USED']),
});
export type PasscodeView = z.infer<typeof passcodeSchema>;

export const verifiedPasscodeSchema = z.object({
  id: z.string(),
  guestName: z.string(),
  flat: flatRefSchema.nullable(),
  validUntil: z.iso.datetime(),
  entriesLeft: z.number().int(),
});
export type VerifiedPasscode = z.infer<typeof verifiedPasscodeSchema>;
