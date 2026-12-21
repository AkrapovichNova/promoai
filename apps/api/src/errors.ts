import { ERROR_CODES, ERROR_STATUS, RETRYABLE, type ErrorCode } from '@promoai/shared';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(code: ErrorCode, message?: string, details?: unknown) {
    super(message ?? code);
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.retryable = RETRYABLE[code];
    this.details = details;
  }
}

export const badRequest = (message = 'Invalid request data', details?: unknown) =>
  new AppError(ERROR_CODES.VALIDATION, message, details);
export const unauthorized = (message = 'Authentication required') =>
  new AppError(ERROR_CODES.UNAUTHORIZED, message);
export const forbidden = (message = 'You do not have access to this resource') =>
  new AppError(ERROR_CODES.FORBIDDEN, message);
export const notFound = (what = 'Resource') => new AppError(ERROR_CODES.NOT_FOUND, `${what} not found`);
export const conflict = (message: string) => new AppError(ERROR_CODES.CONFLICT, message);
export const limitReached = (message: string) => new AppError(ERROR_CODES.LIMIT_REACHED, message);
