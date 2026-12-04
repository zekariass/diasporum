/**
 * The backend error envelope (platform.api.error.ApiError) sends field errors as
 * a `fieldErrors` map; the client must surface them, and give 409/429 their own
 * codes instead of "unexpected error".
 */
import { ApiError } from '@/core/api/api-error';

describe('ApiError.fromHttpResponse', () => {
  it('maps backend fieldErrors to validationErrors', () => {
    const err = ApiError.fromHttpResponse(400, {
      code: 'VALIDATION_FAILED',
      message: 'Invalid request',
      fieldErrors: { title: 'must not be blank', body: 'too long' },
    });
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.backendCode).toBe('VALIDATION_FAILED');
    expect(err.validationErrors).toEqual([
      { field: 'title', message: 'must not be blank' },
      { field: 'body', message: 'too long' },
    ]);
  });

  it('leaves validationErrors undefined when there are none', () => {
    const err = ApiError.fromHttpResponse(400, { code: 'BAD', fieldErrors: {} });
    expect(err.validationErrors).toBeUndefined();
  });

  it('still accepts the legacy errors list', () => {
    const err = ApiError.fromHttpResponse(422, { errors: [{ field: 'x', message: 'bad' }] });
    expect(err.validationErrors).toEqual([{ field: 'x', message: 'bad' }]);
  });

  it('gives 409 and 429 dedicated codes and messages', () => {
    const conflict = ApiError.fromHttpResponse(409, { code: 'LABEL_ALREADY_PURCHASED' });
    expect(conflict.code).toBe('CONFLICT');
    expect(conflict.userMessage).not.toBe('An unexpected error occurred.');
    const limited = ApiError.fromHttpResponse(429, { code: 'RATE_LIMITED' });
    expect(limited.code).toBe('RATE_LIMITED');
    expect(limited.userMessage).toMatch(/too many/i);
  });
});
