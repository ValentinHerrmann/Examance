import { saveStudentEncrypted, saveSubmissionEncrypted, sealScan } from "#lib/db/dbEncryption";
import { pseudonymFor } from "#lib/services/pseudonymRekey";
import { joinKey } from "#lib/crypto/pseudonymKey";
import type { StudentRecord, SubmissionRecord } from "#lib/db/schema";
import { buildOmrScoreRecord } from "#lib/grading/omrResult";
import type { OmrRunInfo } from "#lib/grading/omrSettings";
import { scoreRepository } from "#lib/repositories/scoreRepository";
import { withTemplate } from "#lib/grading/omrTemplateChoice";
import { versionIdOf } from "#lib/exam/versions";
import { bookletVersionId, versionMismatch, type VersionedExam } from "#lib/scan/scanVersions";
import { idOfFallbackCode, onlyExtraPaper, type StudentBooklet } from "#lib/scan/pageGrouping";
import { assembleBooklet, mergeCheckedRows, submissionToJoin, type Assembled } from "#lib/scan/bookletAssembly";
import { IngestStopped, type IngestDeps, type IngestWarning, type OmrReading } from "#lib/scan/ingestTypes";

/** The student row a scan writes: a student already in the exam keeps every stored field (e-mail, list data, course link, per-exam overrides, ...) and the scan only fills an empty name, number or fallback code. The save replaces the whole sealed record, so starting from the scan would erase them. */
export function mergeScannedStudent(existing: StudentRecord | undefined, scanned: StudentRecord): StudentRecord {
  if (!existing) return scanned;
  const { studentName, studentNumber, fallbackCode, ...identity } = scanned;
  // Existing first so fields added later are never forgotten (issue #455); the scan's pseudonym and placeholders still win.
  return {
    ...existing,
    ...identity,
    studentName: existing.studentName || studentName,
    studentNumber: existing.studentNumber || studentNumber,
    fallbackCode: existing.fallbackCode || fallbackCode,
  };
}

/** The student row a scan writes, or null when the stored row failed to decrypt: sealing the merge would replace its real payload with the scan's blanks. */
export function studentToWrite(existing: StudentRecord | undefined, scanned: StudentRecord): StudentRecord | null {
  return existing?.decryptFailed ? null : mergeScannedStudent(existing, scanned);
}

/** Assembles the booklet PDF (filling an earlier scan's placeholders when there is one), seals it and writes student, submission and OMR scores through their repositories. *known* holds the exam's students by join key; *templatePages* is the exam's page count when known. */
export async function saveBooklet(
  booklet: StudentBooklet,
  deps: Pick<IngestDeps, "examId" | "getSessionKey">,
  omrRun: OmrRunInfo,
  omrResults: OmrReading[],
  known: ReadonlyMap<string, StudentRecord> = new Map(),
  more: { templatePages?: number; warnings?: IngestWarning[]; submissions?: readonly SubmissionRecord[]; pageCodes?: boolean; exam?: VersionedExam } = {},
): Promise<{ submissionId: string; label: string } & Pick<Assembled, "placed" | "positions">> {
  const { templatePages = 0, warnings = [], submissions = [], pageCodes = false, exam } = more;
  const { examId } = deps;
  const lib = await import("pdf-lib");
  const key = deps.getSessionKey();
  // Never stored unsealed or under a zero IV: the upload stops and its files can be uploaded again after unlocking.
  if (!key) throw new IngestStopped("locked");
  // The raw QR value never becomes a key or a plain column: it is keyed per exam and sealed into the identity (issue #177).
  const pseudonym = await pseudonymFor(examId, booklet.pseudonymId);
  const coded = booklet.pageRefs.some((r) => r.page !== undefined);
  const extraOnly = onlyExtraPaper(booklet, pageCodes);
  // Unset while the exam has one version or no code was read: the default version, as before versions.
  const versionId = bookletVersionId(exam, booklet.versionLabel);
  // New pages fill only a scan of their own version.
  const sameVersion = (s: SubmissionRecord) => !versionId || !exam || versionIdOf(s, exam) === versionId;
  // An `ID-x` scan joins the earlier scan of that unmatched student (`BookletCollector` reuses its raw); any other unmatched scan is new.
  const joinable = !booklet.isUnmatched || idOfFallbackCode(booklet.fallbackCode) !== null;
  const earlier = (coded || extraOnly) && joinable ? await submissionToJoin(examId, pseudonym.pseudonymHmac, key, submissions, true, sameVersion) : null;

  const label = booklet.studentName || booklet.fallbackCode;
  // The id first: the scan's ciphertext is bound to its submission (AAD, issue #178), and a missing-pages note links to it (issue #381).
  const subId: string = earlier?.id ?? crypto.randomUUID();
  // Read before anything of this submission is written: a joined scan's checked rows are merged, never overwritten.
  const stored = earlier ? await scoreRepository.getBySubmissionId(examId, subId, key) : [];
  // Typed points count as grading too (as `loadUngradedScan` decides): such a scan gets no tilt note and keeps its count.
  const joined = earlier && { ...earlier, graded: earlier.graded || stored.some((row) => !row.omrMeta) };
  const { scanBuffer, placed, positions, repeated, tiltedPages } = await assembleBooklet(lib, booklet, joined, templatePages, label, warnings, subId);

  const { ct: scanCt, iv: scanIv } = await sealScan(subId, scanBuffer, key);

  const scanned: StudentRecord = {
    ...pseudonym,
    examId,
    fallbackCode: booklet.fallbackCode,
    studentName: booklet.studentName,
    studentNumber: booklet.studentNumber,
    piiCt: new Uint8Array([0]),
    piiIv: new Uint8Array(12),
  };
  const existing = known.get(await joinKey(scanned));
  const mismatch = versionMismatch(exam, existing?.versionId, versionId, label);
  if (mismatch) warnings.push(mismatch);
  const student = studentToWrite(existing, scanned);
  if (student) await saveStudentEncrypted(student, key);
  else warnings.push({ kind: "studentUnreadable", student: label });

  if (repeated.length) warnings.push({ kind: "repeatedPages", student: label, pages: repeated, graded: Boolean(joined?.graded) });
  // Written once per booklet, not per MC question and pupil: hundreds of sequential requests in server mode.
  const omrScores = omrResults
    .filter((reading) => placed.has(reading.pageRef))
    .map(({ result, pageStats, template }) => buildOmrScoreRecord(result, { id: crypto.randomUUID(), submissionId: subId, run: withTemplate(omrRun, template), pageStats }));
  const toSave = earlier ? mergeCheckedRows(omrScores, stored) : omrScores;
  // A joined scan's rows go first: if saving the scan then fails, a retry still finds its placeholders and reads them again. A new submission must exist before its rows.
  if (earlier) await scoreRepository.saveMany(examId, subId, toSave, key);

  await saveSubmissionEncrypted(
    {
      id: subId,
      examId,
      pseudonymHmac: pseudonym.pseudonymHmac,
      pseudonymVersion: pseudonym.pseudonymVersion,
      ...(versionId ? { versionId } : {}),
      scanCt,
      scanIv,
      createdAt: earlier?.createdAt ?? new Date().toISOString(),
    },
    key,
    { tilt: tiltedPages },
  );
  if (!earlier) await scoreRepository.saveMany(examId, subId, toSave, key);
  return { submissionId: subId, label, placed, positions };
}
