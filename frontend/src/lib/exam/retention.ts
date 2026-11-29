/** How long a new exam is kept before retention erases it, unless the teacher changes it; one default for the new-exam form, imports, example data and the agent bridge. */
export const DEFAULT_RETENTION_DAYS = 365;

/** The default `retention_until` (ISO date) of an exam created at *now*. */
export function defaultRetentionUntil(now = Date.now()): string {
  return new Date(now + DEFAULT_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
}
