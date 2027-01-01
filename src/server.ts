import { createServer } from 'node:http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { logger } from './config/logger';
import { accountDeletionJob } from './jobs/handlers/accountDeletion';
import { fileCleanupJob } from './jobs/handlers/fileCleanup';
import { passcodeExpiryJob } from './jobs/handlers/passcodeExpiry';
import { paymentChecksJob } from './jobs/handlers/paymentChecks';
import { pushDeliveryJob } from './jobs/handlers/pushDelivery';
import { pushReceiptsJob } from './jobs/handlers/pushReceipts';
import { residentImportsJob } from './jobs/handlers/residentImports';
import { visitTimersJob } from './jobs/handlers/visitTimers';
import { startJobs } from './jobs/runner';
import { startSockets } from './sockets/server';

async function main(): Promise<void> {
  await connectDatabase();
  const server = createServer(createApp());
  const sockets = startSockets(server);
  server.listen(env.PORT, () => {
    logger.info(`API listening on port ${env.PORT}`);
  });
  const stopJobs = startJobs([
    accountDeletionJob,
    fileCleanupJob,
    passcodeExpiryJob,
    paymentChecksJob,
    pushDeliveryJob,
    pushReceiptsJob,
    residentImportsJob,
    visitTimersJob,
  ]);

  let isStopping = false;
  const shutdown = async (signal: string) => {
    if (isStopping) return;
    isStopping = true;
    logger.info(`${signal} received, shutting down`);
    // Also closes the HTTP server, after requests in progress have finished.
    const closed = sockets.close();
    server.closeIdleConnections();
    await closed;
    await stopJobs();
    await disconnectDatabase();
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      shutdown(signal).catch((error: unknown) => {
        logger.error({ err: error }, 'Shutdown failed');
        process.exitCode = 1;
      });
    });
  }
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'API failed to start');
  process.exit(1);
});
