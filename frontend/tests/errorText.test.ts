import { describe, expect, it } from 'vitest';
import { ApiError } from '#lib/api/client';
import { errorStatus, errorText } from '#lib/utils/errorText';

describe('errorText', () => {
  it('gives an Error its message and stringifies anything else', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('plain')).toBe('plain');
    expect(errorText(undefined)).toBe('undefined');
  });
});

describe('errorStatus', () => {
  it('reads a numeric status and ignores everything else', () => {
    expect(errorStatus(new ApiError(409, 'ERR_CONFLICT', 'taken'))).toBe(409);
    expect(errorStatus({ status: 404 })).toBe(404);
    expect(errorStatus({ status: '404' })).toBeUndefined();
    expect(errorStatus(new Error('x'))).toBeUndefined();
    expect(errorStatus(null)).toBeUndefined();
    expect(errorStatus(undefined)).toBeUndefined();
  });
});
