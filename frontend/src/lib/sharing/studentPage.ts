/** Plumbing of the public student pages `/result` and `/teams` (docs/dev/result_sharing.md "Student page"): retries, failure kinds and the anonymous error report. */

import { ApiError } from '#lib/api/client';
import { apiUrl } from '#lib/api/origin';
import { translate } from '#lib/i18n';
import { isTransientError } from '#lib/services/offlineQueue';
import { frontendVersion } from '#lib/stores/versionStore';
import { SHARE_PATH } from './shareCrypto';
import { SIGNUP_PATH } from './signupCrypto';
import { sleep } from '#lib/utils/sleep';

export type StudentPageKind = 'result' | 'teams';
export type ReportStage = 'boot' | 'open' | 'decrypt' | 'viewer' | 'submit';
export type FailureKind = 'gone' | 'busy' | 'network' | 'server' | 'other';

/** 404: the link expired, was revoked or never existed; nothing to retry or report. */
export function failureKind(err: unknown): FailureKind {
  if (!(err instanceof ApiError)) return 'other';
  if (err.status === 404) return 'gone';
  if (err.status === 429) return 'busy';
  if (err.code === 'ERR_NETWORK' || err.status === 408) return 'network';
  return err.status >= 500 ? 'server' : 'other';
}

/** The message for a failure that `withRetry` gave up on; `fallback` is the page's own "could not be loaded". */
export function failureMessage(kind: FailureKind, fallback: string): string {
  if (kind === 'busy') return translate('sharing.studentPage.busy');
  if (kind === 'network') return translate('sharing.studentPage.network');
  return fallback;
}

const RETRY_DELAYS_MS = [2000, 5000];
const MAX_WAIT_MS = 60_000;

/** Runs `fn`, repeating it up to twice on a transient failure (a 429 waits its `Retry-After`, at most a minute); `onWait` gets a notice for each wait. */
export function withRetry<T>(fn: () => Promise<T>, onWait?: (notice: string) => void): Promise<T> {
  const attempt = async (index: number): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (index >= RETRY_DELAYS_MS.length || !isTransientError(err)) throw err;
      const retryAfter = err instanceof ApiError && err.retryAfterSeconds ? err.retryAfterSeconds * 1000 : 0;
      const waitMs = Math.min(Math.max(retryAfter, RETRY_DELAYS_MS[index]), MAX_WAIT_MS);
      const seconds = Math.ceil(waitMs / 1000);
      onWait?.(translate(failureKind(err) === 'busy' ? 'sharing.studentPage.busyRetry' : 'sharing.studentPage.networkRetry', { seconds }));
      await sleep(waitMs);
      return attempt(index + 1);
    }
  };
  return attempt(0);
}

const URL_IN_TEXT = /https?:\/\/[^\s'"()]+/g;
const LINK_LIKE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.[\w-]+)?/gi;
const QUOTED = /"[^"]*"|'[^']*'/g;

/** A short, shareable description of an error: type and message without URLs' queries or fragments, link ids or quoted input (a parse error can quote data). */
export function errorRef(err: unknown): string {
  let name: string = typeof err;
  let message = String(err);
  if (err instanceof ApiError) {
    name = 'ApiError';
    message = `${err.status} ${err.code}`;
  } else if (err instanceof Error) {
    name = err.name;
    message = err.message;
  }
  const text = `${name}: ${message}`
    .replace(URL_IN_TEXT, (u) => {
      try {
        return new URL(u).pathname;
      } catch {
        return '<url>';
      }
    })
    .replace(LINK_LIKE, '<id>')
    .replace(QUOTED, '"…"');
  return text.slice(0, 120);
}

const BROWSERS: readonly [string, RegExp][] = [
  ['Instagram', /Instagram (\d+)/],
  ['Facebook', /FBAV\/(\d+)/],
  ['Google app', /GSA\/(\d+)/],
  ['Edge', /Edg(?:A|iOS)?\/(\d+)/],
  ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Opera', /OPR\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
  // Last: Android WebViews also carry "Version/", but match Chrome first.
  ['Safari', /Version\/(\d+)/],
];

const SYSTEMS: readonly [string, RegExp][] = [
  ['iOS', /(?:iPhone|iPad|iPod).* OS (\d+)_/],
  ['Android', /Android (\d+)/],
  ['Windows', /Windows NT (\d+)/],
  ['macOS', /Mac OS X (\d+)/],
  ['Linux', /(Linux)/],
];

/** Browser family, major version and system, e.g. "Safari 16 iOS 16" or "Chrome 120 Android 14 WebView"; never the full user agent. */
export function browserSummary(ua: string): string {
  const pick = (list: readonly [string, RegExp][]) => {
    for (const [label, re] of list) {
      const match = re.exec(ua);
      if (match) return match[1] === label ? label : `${label} ${match[1]}`;
    }
    return 'unknown';
  };
  const webView = /; wv\)/.test(ua) ? ' WebView' : '';
  return `${pick(BROWSERS)} ${pick(SYSTEMS)}${webView}`.slice(0, 60);
}

let reported = false;

/** Sends one anonymous report per page load (page, stage, `errorRef`, status, `browserSummary`, app version); never the URL, link, code or names, and never cookies. */
export function reportStudentPageError(page: StudentPageKind, stage: ReportStage, err: unknown): void {
  if (reported || typeof fetch === 'undefined') return;
  reported = true;
  const status = err instanceof ApiError && err.status ? err.status : null;
  const body = { page, stage, error: errorRef(err), status, browser: browserSummary(navigator.userAgent), version: frontendVersion.slice(0, 40) };
  void fetch(apiUrl('/api/v1/client-reports'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => {});
}

/** The student page a path belongs to, or null. */
export function studentPageOf(pathname: string): StudentPageKind | null {
  if (pathname === SHARE_PATH) return 'result';
  if (pathname === SIGNUP_PATH) return 'teams';
  return null;
}
