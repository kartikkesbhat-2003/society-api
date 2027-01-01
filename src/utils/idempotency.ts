import type { Request } from 'express';
import { z } from 'zod';

const HEADER = 'Idempotency-Key';
const keySchema = z
  .string({ error: `The ${HEADER} header is required` })
  .regex(/^[\w-]{8,64}$/, `The ${HEADER} header is invalid`);

/** Sent with requests that must not take effect twice when they are repeated on poor signal. */
export const getIdempotencyKey = (req: Pick<Request, 'get'>) => keySchema.parse(req.get(HEADER));
