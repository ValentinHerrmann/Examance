/** The account's criterion sheets (issue #387) and rooms (issue #389) in a whole-workspace archive: both are plaintext server libraries without student data, read for an export and written before the roster on import. */
import { ApiError } from '#lib/api/client';
import { errorText } from '#lib/utils/errorText';
import { createCriterionSheet, listCriterionSheets } from '#lib/api/criterionSheets';
import type { GradeItemRecord, RubricContent } from '#lib/db/schema';
import { MAX_ROOMS, type Room } from '#lib/participation/rooms';
import { fetchRooms, saveRoom } from '#lib/participation/roomsApi';
import { addMissing, bump, type ArchiveReport } from './report';

export interface ArchivedSheet {
  id: string;
  name: string;
  content: RubricContent;
}

const asList = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const taken = (err: unknown) => err instanceof ApiError && (err.status === 409 || err.status === 404);

/** The own sheets and rooms for an export; a library that cannot be read is reported missing, never silently dropped. */
export async function loadArchivedLibrary(report: ArchiveReport): Promise<{ criterionSheets: ArchivedSheet[]; rooms: Room[] }> {
  const [sheets, rooms] = await Promise.allSettled([listCriterionSheets(), fetchRooms()]);
  if (sheets.status === 'rejected' || rooms.status === 'rejected') addMissing(report, { reason: 'libraryUnavailable', exam: '' });
  const criterionSheets = sheets.status === 'fulfilled' ? sheets.value.map(({ id, name, content }) => ({ id, name, content })) : [];
  return { criterionSheets, rooms: rooms.status === 'fulfilled' ? rooms.value : [] };
}

/** Writes the archive's sheets and returns their ids mapped to the ones written; a sheet already in the account stays as it is. */
async function importSheets(payload: Record<string, any>, report: ArchiveReport, errors: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const archived = asList<ArchivedSheet>(payload.criterionSheets).filter((s) => s.id && s.name && s.content);
  if (!archived.length) return map;
  const own = new Set((await listCriterionSheets()).map((s) => s.id));
  for (const sheet of archived) {
    if (own.has(sheet.id)) {
      map.set(sheet.id, sheet.id);
      bump(report, 'criterionSheets', 'alreadyPresent');
      continue;
    }
    try {
      map.set(sheet.id, (await writeSheet(sheet, report)).id); // NOSONAR: one at a time, in archive order
    } catch (err) {
      errors.push(`Criterion sheet ${sheet.name}: ${errorText(err)}`);
      bump(report, 'criterionSheets', 'failed');
    }
  }
  return map;
}

/** Creates one sheet; an id another account holds is retried under a fresh one. */
async function writeSheet(sheet: ArchivedSheet, report: ArchiveReport): Promise<{ id: string }> {
  try {
    const written = await createCriterionSheet(sheet.name, sheet.content, sheet.id);
    bump(report, 'criterionSheets', 'created');
    return written;
  } catch (err) {
    if (!taken(err)) throw err;
    const written = await createCriterionSheet(sheet.name, sheet.content);
    bump(report, 'criterionSheets', 'newId');
    return written;
  }
}

/** Writes the archive's rooms the account does not have yet, up to the room limit; rooms are per account, so ids never clash with another teacher's. */
async function importRooms(payload: Record<string, any>, report: ArchiveReport, errors: string[]): Promise<void> {
  const archived = asList<Room>(payload.rooms).filter((r) => r.id && r.name && Array.isArray(r.cells));
  if (!archived.length) return;
  const own = new Set((await fetchRooms()).map((r) => r.id));
  for (const room of archived) {
    if (own.has(room.id)) {
      bump(report, 'rooms', 'alreadyPresent');
      continue;
    }
    if (own.size >= MAX_ROOMS) {
      // Plans keep a copy of their room's tables, so a room left out still leaves a working plan.
      bump(report, 'rooms', 'failed');
      continue;
    }
    try {
      await saveRoom(room); // NOSONAR: one at a time, in archive order
      own.add(room.id);
      bump(report, 'rooms', 'created');
    } catch (err) {
      errors.push(`Room ${room.name}: ${errorText(err)}`);
      bump(report, 'rooms', 'failed');
    }
  }
}

/** Points sheet uses in the payload's grade items at the sheet ids written; a use whose sheet did not arrive keeps its snapshot, as after a library delete. */
export function remapSheetUses(items: readonly GradeItemRecord[], sheets: ReadonlyMap<string, string>): void {
  for (const item of items) {
    const id = item.rubric?.sheetId;
    if (id && sheets.has(id) && sheets.get(id) !== id) item.rubric = { ...item.rubric!, sheetId: sheets.get(id)! };
  }
}

/** Imports the archive's sheets and rooms before the roster and rewrites the sheet links of its grade items. */
export async function importLibrary(payload: Record<string, any>, report: ArchiveReport, errors: string[]): Promise<void> {
  const sheets = await importSheets(payload, report, errors);
  remapSheetUses(asList<GradeItemRecord>(payload.gradeItems), sheets);
  await importRooms(payload, report, errors);
}

