import { MINUTE } from '../../config/constants';
import { expirePasscodes } from '../../modules/passcodes/passcodes.service';
import type { JobDefinition } from '../runner';

export const passcodeExpiryJob: JobDefinition = {
  name: 'passcode-expiry',
  intervalMs: MINUTE,
  run: expirePasscodes,
};
