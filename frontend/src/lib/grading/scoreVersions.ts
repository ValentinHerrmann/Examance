/** Which version of each stored score row an open sheet works on (its payload IV), so a save can tell a row changed on another device from one this tab wrote itself (docs/dev/storage_modes.md "Two devices"). */
import type { ExerciseScoreRecord } from '#lib/db/schema';
import { uint8ArrayToBase64 } from '#lib/crypto/aesGcm';

type Sealed = Pick<ExerciseScoreRecord, 'payloadCt' | 'payloadIv'>;
interface Version extends Sealed {
  /** `now()` when it was read or written. */
  at: number;
}

/** The score rows a sheet was built from; an exercise without a row counts as "nothing stored". */
export interface SheetRead {
  at: number;
  rows: Map<string, Version>;
}

let clock = 0;
/** Take it before reading: a write of this tab that lands during the read is newer. */
export const now = (): number => ++clock;

/** This tab's last write per row, whichever view made it: its own writes never count as "changed elsewhere". */
const ownWrites = new Map<string, Version>();

/** Records a write of this tab that was stored or queued; no *sealed* = the row is gone. */
export function noteOwnWrite(submissionId: string, exerciseId: string, sealed: Sealed = {}): void {
  ownWrites.set(`${submissionId}:${exerciseId}`, { payloadCt: sealed.payloadCt, payloadIv: sealed.payloadIv, at: now() });
}

export function sheetRead(rows: readonly ExerciseScoreRecord[], at: number): SheetRead {
  return { at, rows: new Map(rows.map((row) => [row.exerciseId, { payloadCt: row.payloadCt, payloadIv: row.payloadIv, at }])) };
}

/** The version the sheet builds on: what it read, or what this tab wrote since. */
export function knownVersion(read: SheetRead, submissionId: string, exerciseId: string): Sealed {
  const seen = read.rows.get(exerciseId) ?? { at: read.at };
  const own = ownWrites.get(`${submissionId}:${exerciseId}`);
  return own && own.at > seen.at ? own : seen;
}

const setValues = (map: object = {}) => Object.entries(map).filter(([, v]) => v !== null && v !== undefined).sort(([a], [b]) => a.localeCompare(b));

type Points = Pick<ExerciseScoreRecord, 'partScores' | 'selectedOptions' | 'omrMeta'> & { score?: number | null };

/** Whether two rows say the same: points, parts, ticked options and their origin. */
export function samePoints(a: Points | undefined, b: Points | undefined): boolean {
  const view = (row: Points | undefined) => JSON.stringify([row?.score ?? null, setValues(row?.partScores), row?.selectedOptions ?? [], row?.omrMeta ?? null]);
  return view(a) === view(b);
}

export const ivOf = (row: Sealed | undefined): string | null => (row?.payloadIv ? uint8ArrayToBase64(row.payloadIv) : null);

/** Whether the stored row is another one than the sheet builds on. */
export const changedElsewhere = (read: SheetRead, submissionId: string, exerciseId: string, stored: Sealed | undefined): boolean =>
  ivOf(stored) !== ivOf(knownVersion(read, submissionId, exerciseId));
