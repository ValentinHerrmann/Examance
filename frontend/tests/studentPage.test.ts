import { describe, it, expect } from 'vitest';
import { ApiError } from '../src/lib/api/client';
import { browserSummary, errorRef, failureKind, withRetry } from '../src/lib/sharing/studentPage';

describe('student page helpers', () => {
  it('sorts failures into what a student can do about them', () => {
    expect(failureKind(new ApiError(404, 'ERR_SHARE_NOT_FOUND', 'x'))).toBe('gone');
    expect(failureKind(new ApiError(429, 'ERR_UNKNOWN', 'x'))).toBe('busy');
    expect(failureKind(new ApiError(0, 'ERR_NETWORK', 'x'))).toBe('network');
    expect(failureKind(new ApiError(503, 'ERR_BLOB_STORE_UNAVAILABLE', 'x'))).toBe('server');
    expect(failureKind(new TypeError('x'))).toBe('other');
  });

  it('keeps links, fragments and quoted data out of an error reference', () => {
    const err = new TypeError(
      'Failed to fetch https://app.example/result#3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b.AAAAAAAAAAAAAAAAAAAAAA near "Doe, Jane"'
    );
    const ref = errorRef(err);
    expect(ref).toBe('TypeError: Failed to fetch /result near "…"');
    expect(errorRef(new ApiError(429, 'ERR_UNKNOWN', 'x'))).toBe('ApiError: 429 ERR_UNKNOWN');
  });

  it('names browser and system without the full user agent', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
    const webview = 'Mozilla/5.0 (Linux; Android 14; SM-A146B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36';
    expect(browserSummary(iphone)).toBe('Safari 16 iOS 16');
    expect(browserSummary(webview)).toBe('Chrome 120 Android 14 WebView');
  });

  it('retries a transient failure and gives up on a final one', async () => {
    let calls = 0;
    const flaky = () => (++calls < 2 ? Promise.reject(new ApiError(0, 'ERR_NETWORK', 'x')) : Promise.resolve('ok'));
    const notices: string[] = [];
    await expect(withRetry(flaky, (n) => notices.push(n))).resolves.toBe('ok');
    expect(notices).toHaveLength(1);
    await expect(withRetry(() => Promise.reject(new ApiError(404, 'ERR_SHARE_NOT_FOUND', 'x')))).rejects.toBeInstanceOf(ApiError);
  }, 10_000);
});
