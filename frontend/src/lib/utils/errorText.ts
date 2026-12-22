/** An error's message, or the stringified value when something other than an Error was thrown. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The thrown value's `message` when it has a string one, else undefined (callers add their own fallback). */
export function errorMessage(err: unknown): string | undefined {
  const message = (err as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' ? message : undefined;
}

/** The HTTP status an API error carries (`ApiError.status`), or undefined for anything else. */
export function errorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** A failure line: *prefix* followed by the error's message when an Error was thrown (anything else adds nothing). */
export function failureText(prefix: string, err: unknown): string {
  return `${prefix} ${err instanceof Error ? err.message : ''}`.trim();
}
