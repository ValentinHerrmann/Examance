import type { ReviewPrintOptions } from './reviewPrint';

/** Kept apart from `reviewPrint.ts` so the prefs (eager UI) do not pull its PDF and OMR code. */
export const DEFAULT_REVIEW_PRINT: ReviewPrintOptions = { short: true, strip: 'none', summary: false, attach: false };
