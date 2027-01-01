import pino from 'pino';
import { env } from './env';

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-csrf-token"]',
      'res.headers["set-cookie"]',
    ],
    censor: '[redacted]',
  },
  // Only in a local terminal: pino-pretty is a dev dependency and is missing on hosted servers.
  ...(env.NODE_ENV === 'development' &&
    process.stdout.isTTY && { transport: { target: 'pino-pretty' } }),
});
