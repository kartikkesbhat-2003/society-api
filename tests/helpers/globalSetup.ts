import { MongoMemoryReplSet } from 'mongodb-memory-server';

declare global {
  var mongoServer: MongoMemoryReplSet | undefined;
}

/** One replica set for all test files; each file uses its own database. */
export default async function globalSetup(): Promise<void> {
  const server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  globalThis.mongoServer = server;
  process.env.TEST_MONGODB_URI = server.getUri();
}
