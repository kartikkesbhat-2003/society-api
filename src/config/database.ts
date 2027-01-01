import mongoose, { type ConnectOptions } from 'mongoose';
import { env } from './env';
import { logger } from './logger';

export async function connectDatabase(
  uri: string = env.MONGODB_URI,
  options: ConnectOptions = {},
): Promise<void> {
  mongoose.set('strictQuery', 'throw');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, ...options });
  // Unique indexes enforce security rules, so do not accept traffic until they exist.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  logger.info('Database connected and indexes ready');
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
