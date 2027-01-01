import { MINUTE, SECOND } from '../config/constants';
import { logger } from '../config/logger';
import { RecurringJobModel } from './jobs.model';

export interface JobDefinition {
  name: string;
  intervalMs: number;
  run: () => Promise<unknown>;
}

const POLL_MS = 5 * SECOND;
/** If an instance dies mid-run, another may take over after this long. */
const LOCK_MS = 10 * MINUTE;

/** Runs the job if it is due and no other instance holds it. Returns whether it ran. */
export async function runIfDue(job: JobDefinition): Promise<boolean> {
  const now = new Date();
  await RecurringJobModel.updateOne(
    { _id: job.name },
    { $setOnInsert: { runAt: now, lockedUntil: now } },
    { upsert: true },
  );
  const claimed = await RecurringJobModel.findOneAndUpdate(
    { _id: job.name, runAt: { $lte: now }, lockedUntil: { $lte: now } },
    { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
  ).lean();
  if (!claimed) return false;

  try {
    await job.run();
  } catch (error) {
    logger.error({ err: error, job: job.name }, 'Job failed');
  }
  await RecurringJobModel.updateOne(
    { _id: job.name },
    { $set: { runAt: new Date(Date.now() + job.intervalMs), lockedUntil: new Date() } },
  );
  return true;
}

/** Starts polling and returns a function that stops it and waits for work in progress. */
export function startJobs(jobs: JobDefinition[]): () => Promise<void> {
  const running = new Map<string, Promise<void>>();

  // Each job runs on its own, so a long import cannot delay a waiting visitor.
  const start = (job: JobDefinition) => {
    if (running.has(job.name)) return;
    const run = runIfDue(job)
      .then(() => undefined)
      .catch((error: unknown) => {
        logger.error({ err: error, job: job.name }, 'Job could not be claimed');
      })
      .finally(() => running.delete(job.name));
    running.set(job.name, run);
  };
  const timer = setInterval(() => {
    jobs.forEach(start);
  }, POLL_MS);

  return async () => {
    clearInterval(timer);
    await Promise.all(running.values());
  };
}
