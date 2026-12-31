/**
 * Example data for a new account (issue #120): invented exercises, exams and graded booklets from the demo
 * instance, shipped as a plain archive payload in `static/example-data/` (built by docs/demo-instance/export-example.mjs).
 * It goes through the archive importer, so results follow the storage mode and are sealed under the live key.
 */
import { get } from 'svelte/store';
import { defaultRetentionUntil } from '#lib/exam/retention';
import { retentionWindow } from '#lib/stores/capabilities';
import { sessionStore } from '#lib/stores/session';
import { collectHttpErrors, describeHttpErrors } from '#lib/stores/httpErrorStore';
import { applyResolutions, type DecisionMap, type ResolvedPayload } from '#lib/archive/conflicts';
import { asList, type ArchivePayload } from '#lib/archive/format';
import { applyArchive, type ImportResult } from '#lib/archive/unpacker';
import { decodeBinary } from '#lib/archive/binary';
import { newReport } from '#lib/archive/report';
import { translate } from '#lib/i18n';

const BASE = '/example-data';

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url, { cache: 'no-cache' });
  // The static host answers unknown paths with the SPA shell, so check the type too.
  if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) {
    throw new Error(translate('dashboard.exampleData.unavailable'));
  }
  return res;
}

/** Payload tables whose ids are global keys on the server; exams, exercises and MC groups get theirs from `applyResolutions`. */
const FRESH_ID_TABLES = ['courses', 'rosterStudents', 'courseEnrolments', 'gradeItems', 'gradeEntries', 'participationNotes', 'criterionSheets'];

/** The payload text with every course, course student, enrolment, grade, note and sheet under a fresh id; ids are UUIDs, which never occur inside base64, so a text replace reaches every link (seats, teams, sheet uses, exam links). */
// Only UUIDs are safe to replace as text; a short id like 'e' would hit every key containing that letter.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function withFreshRosterIds(text: string): string {
  const parsed = JSON.parse(text) as ArchivePayload;
  const ids = FRESH_ID_TABLES.flatMap((table) => (parsed[table] ?? []) as { id: string }[]).map((row) => row.id).filter((id) => UUID.test(id ?? ''));
  return ids.reduce((acc: string, id: string) => acc.replaceAll(id, crypto.randomUUID()), text);
}

export interface ExampleDataOptions {
  /** Keep the payload's own ids: only for a server nobody else uses (the demo, issue #608), so its pages keep their address. */
  keepIds?: boolean;
  /** Submissions left out, with their scores: papers whose scan is still to come. */
  withoutSubmissions?: ReadonlySet<string>;
}

/** Drops papers and their scores; the students stay on the class list. */
function dropSubmissions(raw: ArchivePayload, ids: ReadonlySet<string>): void {
  raw.submissions = asList<{ id: string }>(raw.submissions).filter((row) => !ids.has(row.id)) as ArchivePayload['submissions'];
  raw.exerciseScores = asList<{ submissionId: string }>(raw.exerciseScores).filter((row) => !ids.has(row.submissionId)) as ArchivePayload['exerciseScores'];
}

/** Loads the bundled payload with its scans and, unless told otherwise, gives every exam, exercise, MC group, course and course student a fresh id. */
async function loadPayload({ keepIds = false, withoutSubmissions }: ExampleDataOptions): Promise<ResolvedPayload> {
  // Many accounts on one server import the same courses, students and grades, whose ids are global keys there.
  const bundled = await (await fetchOk(`${BASE}/example.json`)).text();
  const raw = decodeBinary(JSON.parse(keepIds ? bundled : withFreshRosterIds(bundled))) as ArchivePayload;
  if (withoutSubmissions) dropSubmissions(raw, withoutSubmissions);
  // Static reads of a few bundled scans, so they load in parallel.
  await Promise.all(
    asList<{ scanFile?: string; scanBytes?: Uint8Array }>(raw.submissions)
      .filter((sub) => sub.scanFile)
      .map(async (sub) => {
        sub.scanBytes = new Uint8Array(await (await fetchOk(`${BASE}/${sub.scanFile}`)).arrayBuffer());
        delete sub.scanFile;
      })
  );

  // Import-as-copy for everything: many accounts on one server get the same example data.
  const decisions: DecisionMap = new Map();
  const copy = (kind: 'exam' | 'exercise' | 'mcGroup', rows: unknown) => {
    for (const row of asList<{ id: string }>(rows)) decisions.set(row.id, { id: row.id, kind, choice: 'import-as-copy' });
  };
  if (!keepIds) {
    copy('exam', raw.exams);
    copy('exercise', raw.exercises);
    copy('mcGroup', raw.examMcGroups);
  }
  // A copied exam's submissions, scores and reviews get fresh ids there too: they are global keys on the server.
  const { payload } = applyResolutions(raw, decisions);

  const retentionUntil = defaultRetentionUntil(Date.now(), retentionWindow());
  const createdAt = new Date().toISOString();
  for (const exam of payload.exams ?? []) Object.assign(exam, { retentionUntil, createdAt });
  return payload;
}

/** Adds the example data to the open workspace. @throws when locked or the data cannot be loaded. */
export async function addExampleData(opts: ExampleDataOptions = {}): Promise<ImportResult> {
  if (!get(sessionStore).sessionKey) throw new Error(translate('workspace.archive.lockedCannotImport'));
  const payload = await loadPayload(opts);
  const report = newReport('import', translate('dashboard.exampleData.reportName'));
  const { result, errors } = await collectHttpErrors(() => applyArchive(payload, undefined, { report }));
  report.problems.push(...describeHttpErrors(errors));
  return result;
}
