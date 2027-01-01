import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z } from 'zod';
import { logger } from '../config/logger';
import { AppError, notFound } from '../utils/AppError';
import { getRequestId } from '../utils/requestMeta';

export const notFoundHandler: RequestHandler = () => {
  throw notFound('Route not found.');
};

/** Errors raised by Express and its body parsers carry a 4xx status and a type. */
function isHttpClientError(error: unknown): error is Error & { status: number } {
  return (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  );
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof z.ZodError) {
    const details = error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return new AppError(400, 'VALIDATION_FAILED', 'Please check the details entered.', { details });
  }
  if (isHttpClientError(error)) {
    return new AppError(error.status, 'BAD_REQUEST', 'The request could not be read.');
  }
  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const appError = toAppError(error);
  if (appError.status >= 500) logger.error({ err: error, requestId: req.id }, 'Request failed');
  const { details, retryAfterSeconds } = appError.options;
  if (retryAfterSeconds !== undefined) res.set('Retry-After', String(retryAfterSeconds));
  res.status(appError.status).json({
    success: false,
    error: { code: appError.code, message: appError.message, details: details ?? [] },
    requestId: getRequestId(req),
  });
};
