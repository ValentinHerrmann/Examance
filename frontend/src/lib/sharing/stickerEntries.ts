import type { ExerciseRecord, StudentRecord } from '#lib/db/schema';
import { printedLabel, type StickerEntry } from '#lib/qr/stickerSheet';
import { studentRepository } from '#lib/repositories/studentRepository';
import { numberStudents, positionLabel } from '#lib/students/classList';
import { formatStudentName, parseStudentQr, stickerRawOf } from '#lib/utils/studentQr';
import { translate } from '#lib/i18n';
import { printedExtension } from '#lib/students/timeExtension';

/** The printable students in class-list order with their numbers (issue #266) and time extensions (issue #265): those with a sticker payload (listed on the Students page); hand-added rows without one are left out. */
/** *baseMinutes* (`examBaseMinutes`) turns a share into its printed minutes. */
export function stickerEntries(students: readonly StudentRecord[], baseMinutes?: number | null): StickerEntry[] {
    const numbered = numberStudents(students);
    const highest = Math.max(0, ...numbered.map((n) => n.position));
    return numbered.flatMap(({ student: st, position }) => {
        const raw = stickerRawOf(st);
        if (!raw) return [];
        const extension = st.timeExtension ? { extension: printedExtension(st.timeExtension, baseMinutes) } : {};
        return [{ label: formatStudentName(st.studentName) || raw, number: positionLabel(position, highest), payload: raw, ...extension, ...(st.largePrint ? { largePrint: true } : {}), ...(st.versionId ? { versionId: st.versionId } : {}) }];
    });
}

/** Reads the exam's students for printing; a failed read rejects (never "no students", issue #212). */
export async function loadStickerEntries(examId: string, key: CryptoKey | null, baseMinutes?: number | null): Promise<StickerEntry[]> {
    return stickerEntries(await studentRepository.getByExamId(examId, key), baseMinutes);
}

/** Why the QR codes cannot be printed onto exam copies, or null: a results-only exam (exercise texts withheld) cannot be compiled. */
export function copiesUnavailable(exercises: readonly Pick<ExerciseRecord, 'codeWithheld'>[]): string | null {
    return exercises.some((ex) => ex.codeWithheld) ? translate('sharing.stickers.copiesResultsOnly') : null;
}

/** Students of *entries* whose personalised page codes cannot name them (issue #220): no sticker ID, or an ID another student of *all* (the whole class, also when only some are printed) shares, so the scan could not tell them apart. Labels, in list order. */
export function stickerIdIssues(entries: readonly StickerEntry[], all: readonly StickerEntry[] = entries): { missing: string[]; duplicates: string[] } {
    const idOf = (entry: StickerEntry) => parseStudentQr(entry.payload)?.studentNumber?.trim();
    const count = new Map<string, number>();
    for (const entry of all) {
        const id = idOf(entry);
        if (id) count.set(id, (count.get(id) ?? 0) + 1);
    }
    const missing: string[] = [];
    const duplicates: string[] = [];
    for (const entry of entries) {
        const id = idOf(entry);
        if (!id) missing.push(entry.label);
        else if ((count.get(id) ?? 0) > 1) duplicates.push(entry.label);
    }
    return { missing, duplicates };
}

/** The entries chosen for a run for single students, in list order; *chosen* holds list indexes as strings (payloads may repeat for students without a sticker ID). */
export function chosenEntries(entries: readonly StickerEntry[], chosen: { has(id: string): boolean }): StickerEntry[] {
    return entries.filter((_, i) => chosen.has(String(i)));
}

/** The entries of the student picker whose printed label contains *filter* (case-insensitive), each with its list index as id. */
export function pickerRows(entries: readonly StickerEntry[], filter: string): { entry: StickerEntry; id: string }[] {
    const needle = filter.trim().toLowerCase();
    return entries.map((entry, i) => ({ entry, id: String(i) })).filter(({ entry }) => !needle || printedLabel(entry).toLowerCase().includes(needle));
}
