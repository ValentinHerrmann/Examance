/** Whether two byte arrays hold the same bytes; a missing side only equals another missing side. */
export function bytesEqual(a?: Uint8Array | null, b?: Uint8Array | null): boolean {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
