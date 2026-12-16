import type { ContentfulStatusCode } from 'hono/utils/http-status';

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'GONE'
  | 'RANGE_NOT_SATISFIABLE'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_ERROR';

const STATUS_MAP: Record<ErrorCode, ContentfulStatusCode> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  GONE: 410,
  RANGE_NOT_SATISFIABLE: 416,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: ContentfulStatusCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS_MAP[code];
  }
}

export function errorResponse(err: unknown): {
  status: ContentfulStatusCode;
  body: { error: string; code: ErrorCode };
} {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: { error: err.message, code: err.code },
    };
  }
  return {
    status: 500,
    body: {
      error: err instanceof Error ? err.message : 'Internal server error',
      code: 'INTERNAL_ERROR',
    },
  };
}
