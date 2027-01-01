export interface ErrorDetail {
  path: string;
  message: string;
}

/** An expected failure that is safe to describe to the client. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly options: { details?: ErrorDetail[]; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const unauthorized = (code = 'UNAUTHENTICATED', message = 'Please sign in again.') =>
  new AppError(401, code, message);

export const forbidden = (code = 'FORBIDDEN', message = 'You do not have access to this.') =>
  new AppError(403, code, message);

export const notFound = (message = 'Not found.') => new AppError(404, 'NOT_FOUND', message);

export const conflict = (code: string, message: string) => new AppError(409, code, message);

export const tooManyRequests = (retryAfterSeconds: number) =>
  new AppError(429, 'RATE_LIMITED', `Too many attempts. Try again in ${retryAfterSeconds}s.`, {
    retryAfterSeconds,
  });
