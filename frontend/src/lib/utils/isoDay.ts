/** `YYYY-MM-DD` of the local calendar day of *date* (never UTC, which is the day before or after near midnight). Pure: the agent connector uses it too. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
