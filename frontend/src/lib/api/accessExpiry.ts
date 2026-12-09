/** When the access cookie expires (issue #414): the server reports it with every full session, so a reload refreshes only when it is due instead of rotating the refresh token on every load. Not a secret (a timestamp, never a token). */

import { safeSessionStorage } from '#lib/utils/storage';

const STORAGE_KEY = 'bg_access_expires_at';
/** Refresh this long before the reported expiry, so a reload never starts on a token about to lapse. */
export const REFRESH_MARGIN_MS = 2 * 60_000;

// Undefined until first read; the in-memory copy saves a storage read per check.
let current: string | null | undefined;

/** Records the expiry of the latest auth answer; null (a sign-in step that is not a full session) forgets it. */
export function noteAccessExpiry(expiresAt: string | null): void {
  current = expiresAt;
  if (expiresAt) safeSessionStorage.setItem(STORAGE_KEY, expiresAt);
  else safeSessionStorage.removeItem(STORAGE_KEY);
}

/** Records `access_expires_at` when an answer body carries the field. */
export function noteAccessExpiryFrom(body: unknown): void {
  if (!body || typeof body !== 'object' || !('access_expires_at' in body)) return;
  const value = (body as { access_expires_at: unknown }).access_expires_at;
  noteAccessExpiry(typeof value === 'string' ? value : null);
}

/** Forgets the expiry; at lock and sign-out, so the next session always refreshes first. */
export function clearAccessExpiry(): void {
  noteAccessExpiry(null);
}

/** True when the access token is unknown, unreadable or expires within the margin. */
export function refreshDue(expiresAt: string | null, now: number, marginMs = REFRESH_MARGIN_MS): boolean {
  if (!expiresAt) return true;
  const at = Date.parse(expiresAt);
  return !Number.isFinite(at) || at - now < marginMs;
}

/** Whether this tab should refresh its session now (reload decision). */
export function accessRefreshDue(now = Date.now()): boolean {
  if (current === undefined) current = safeSessionStorage.getItem(STORAGE_KEY);
  return refreshDue(current, now);
}
