import type { RequestHandler } from 'express';
import { Types } from 'mongoose';
import type { z } from 'zod';
import { notFound } from '../utils/AppError';

/** Replaces the body with the parsed result, so unknown fields never reach a service. */
export function validateBody(schema: z.ZodType): RequestHandler {
  return (req, _res, next) => {
    req.body = schema.parse(req.body ?? {});
    next();
  };
}

export const validateIdParam: RequestHandler<{ id: string }> = (req, _res, next) => {
  if (!Types.ObjectId.isValid(req.params.id)) throw notFound();
  next();
};
