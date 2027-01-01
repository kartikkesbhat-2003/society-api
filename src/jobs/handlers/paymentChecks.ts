import { MINUTE } from '../../config/constants';
import { checkOpenPayments } from '../../modules/payments/payments.service';
import type { JobDefinition } from '../runner';

export const paymentChecksJob: JobDefinition = {
  name: 'payment-checks',
  intervalMs: MINUTE,
  run: checkOpenPayments,
};
