/**
 * Backend error envelope (`platform.api.error.ApiError`):
 * `{status, code, message, path, timestamp, fieldErrors}`. `code` is the machine-readable
 * UPPER_SNAKE_CASE reason; `message` is safe to show.
 */
export interface ApiErrorBody {
  status: number;
  code: string;
  message: string;
  path?: string;
  timestamp?: string;
  fieldErrors?: Record<string, string>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors: Record<string, string>;

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.name = "ApiError";
    this.status = body.status;
    this.code = body.code;
    this.fieldErrors = body.fieldErrors ?? {};
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

