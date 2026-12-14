/** An error's message, or the stringified value when something other than an Error was thrown. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
