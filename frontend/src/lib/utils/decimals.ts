// Pure (no store or i18n import): the LaTeX builders and the agent bridge use these.

/** Rounds to two decimals: points, totals, averages and every other value the app shows or stores with at most two. */
export const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Rounds to one decimal: averages, percentages and page coordinates. */
export const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Points as printed on scans, stamps and PDFs: rounded to two decimals with a decimal comma ("7", "2,5", "0,25"). */
export function formatPoints(value: number): string {
  return String(round2(value)).replace('.', ',');
}
