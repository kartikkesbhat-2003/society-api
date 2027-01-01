import { processVisitTimers } from '../../modules/visits/visits.service';
import type { JobDefinition } from '../runner';

export const visitTimersJob: JobDefinition = {
  name: 'visit-timers',
  // Checked on every poll, because a visitor is waiting at the gate.
  intervalMs: 0,
  run: processVisitTimers,
};
