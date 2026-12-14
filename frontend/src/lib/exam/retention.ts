/** How long a new exam is kept before retention erases it, unless the teacher changes it; one default for the new-exam form, imports, example data and the agent bridge. */
export const DEFAULT_RETENTION_DAYS = 365;

/** The default `retention_until` (ISO date) of an exam created at *now*. */
export function defaultRetentionUntil(now = Date.now()): string {
  return new Date(now + DEFAULT_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
}

/** Mirrors the server's default RETENTION_MAX_DAYS (10 years); a later date is never sent. */
export const RETENTION_MAX_DAYS = 3650;

export type RetentionError = 'required' | 'past' | 'tooFar';

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Why *value* (ISO date) cannot be saved as the retention date, or null: an empty field would clear it and an out-of-window date is refused by the server. */
export function retentionError(value: string, now = new Date()): RetentionError | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'required';
  if (value < isoDay(now)) return 'past';
  const latest = new Date(now);
  latest.setDate(latest.getDate() + RETENTION_MAX_DAYS);
  return value > isoDay(latest) ? 'tooFar' : null;
}
