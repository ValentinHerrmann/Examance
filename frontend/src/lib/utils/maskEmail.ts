/** `max.muster@schule.de` as `m***@schule.de`: enough for its owner to recognise. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at > 0 ? `${[...email][0]}***${email.slice(at)}` : '***';
}
