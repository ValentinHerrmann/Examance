/** Raw exam export (issue #82): graded scans, LaTeX source, compiled PDFs, summary and grades as one plaintext ZIP. */
import { get } from 'svelte/store';
import { assertNoUnconfirmedAgentScores } from '#lib/grading/agentSuggestions';
import { buildGradesCsv } from '#lib/analytics/csvExport';
import { buildSubmissionMap } from '#lib/utils/studentLookup';
import { buildGradeRows, computeExamResults, gradingState, type GradeRow, type GradingState } from '#lib/analytics/examResults';
import { logExportAction } from '#lib/gdpr/exportAudit';
import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
import { bindContext, buildExamItems } from '#lib/exam/examContext';
import { compileExamPreview, prepareExamSources } from '#lib/exam/examPreview';
import { printSettingsOf } from '#lib/exam/printLayout';
import { EXPORT_VERSION_PREFIX } from './examExportOptions';
import { exercisesOfVersion, uniqueExercises, versionIdOf, versionsOf } from '#lib/exam/versions';
import { unbindVersion } from '#lib/exam/versionPrint';
import { translate, type TranslationKey } from '#lib/i18n';
import { mergeResources } from '#lib/latex/resources';
import { stripSourceMarkers } from '#lib/latex/sourceMap';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { awaitSessionReady, sessionStore } from '#lib/stores/session';
import { renderGradedPdf } from './gradedPdf';
import { anyReviewPrint, DEFAULT_REVIEW_PRINT, type ReviewPrintOptions } from './reviewPrint';
import { reviewRepository } from '#lib/repositories/reviewRepository';
import { loadScoreBoxContext, type ScoreBoxContext } from '#lib/grading/scoreBoxes';
import { addLatexProjectFiles } from './latexAssets';
import type { ExportProgress, ExportResult } from './progress';
import { renderSummaryPdf, type SummaryInput } from './summaryPdf';
import { exportDateStamp, firstFree, slug, ZipBuilder } from './zip';
import { examFileName, FILE_KIND, type ExamFileFields } from './fileName';
import { addExerciseFolder } from './exerciseExport';
import { exerciseEntry, manifestHeader, ZIP_MANIFEST, type ExamZipManifest } from './zipManifest';
import { examRepository } from '#lib/repositories/examRepository';
import type { ExerciseRecord, GradingReviewItem } from '#lib/db/schema';
import { snapshotRecords } from '#lib/analytics/statisticsSnapshot';
import { statisticsRepository } from '#lib/repositories/statisticsRepository';
import { compareText } from '#lib/utils/listSort';
import { pdfCollector, type PdfCollector } from '#lib/export/pdfCollector';

/** The scan-aid switches as printed (issue #272); older ZIPs without them import as their grading switch. */
function scanAidsOf(exam: Parameters<typeof printSettingsOf>[0]) {
  const { cutCorner, foldStrip, dottedFields, fontSize } = printSettingsOf(exam);
  return { cutCorner, foldStrip, dottedFields, fontSize };
}

export type ExamExportPart = 'graded' | 'gradedCombined' | 'latex' | 'pdf' | 'summary' | 'csv';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const GRADED_SUFFIX: Record<GradingState, string> = { complete: '', partial: FILE_KIND.partial, ungraded: FILE_KIND.ungraded };

type ExamContext = NonNullable<Awaited<ReturnType<typeof loadExamCompileContext>>>;
type CompileInput = ExamContext & { allExercises: ExerciseRecord[]; examItems: ReturnType<typeof buildExamItems>; key: CryptoKey };

export async function runExamExport(
  examId: string,
  selected: Set<string>,
  progress: ExportProgress,
  reviewPrint: ReviewPrintOptions = DEFAULT_REVIEW_PRINT
): Promise<ExportResult> {
  await awaitSessionReady();
  const { sessionKey: key, fallbackSessionKey } = get(sessionStore);
  if (!key) throw new Error(translate('dashboard.sessionState.lockedTitle'));

  progress(translate('export.exam.steps.loading'));
  const ctx = await loadExamCompileContext(examId, key);
  if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
  // Unbound: names and results belong to the whole exam; the sheets bind each version themselves (`versionInputs`).
  const compileInput: CompileInput = { ...ctx, allExercises: ctx.allExercises ?? ctx.exercises, exam: unbindVersion(ctx.exam), examItems: buildExamItems(ctx.exercises, ctx.mcGroups), key };
  ctx.exam = compileInput.exam;

  const zip = new ZipBuilder();
  const warnings: string[] = [];
  /** A failing part becomes a warning; the other parts still go into the ZIP. */
  const part = async (name: TranslationKey, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      warnings.push(translate('export.exam.warnings.failed', { part: translate(name), error: errorText(err) }));
    }
  };
  const has = (p: ExamExportPart) => selected.has(p);
  const onlyVersions = new Set([...selected].filter((k) => k.startsWith(EXPORT_VERSION_PREFIX)).map((k) => k.slice(EXPORT_VERSION_PREFIX.length)));

  // Every run exports plaintext personal data, whichever parts are chosen.
  await logExportAction(examId, 'ZIP', key);

  if (has('latex')) {
    await part('export.exam.options.latex', async () => {
      progress(translate('export.exam.steps.latex'));
      // One LaTeX project per version; the file name carries its label.
      for (const input of versionInputs(compileInput, onlyVersions)) zip.add(examFileName(input.exam, [FILE_KIND.latex], 'zip'), await buildLatexZip(input)); // NOSONAR: one version at a time
      // The exam and its exercises in importable form: this ZIP can be imported again (issue #145).
      warnings.push(...(await addReimportData(zip, compileInput)));
    });
  }
  if (has('pdf')) {
    await part('export.exam.options.pdf', async () => {
      progress(translate('export.exam.steps.compiling'));
      warnings.push(...(await addCompiledPdfs(zip, compileInput, onlyVersions)));
    });
  }
  if (has('graded') || has('gradedCombined') || has('summary') || has('csv')) {
    await addResultParts({ zip, ctx, compileInput, key, fallbackKey: fallbackSessionKey, has, part, progress, warnings, reviewPrint });
  }

  return { zip, fileName: examFileName(ctx.exam, [], 'zip'), warnings };
}

/** One exam as `runExamExport`; several as one ZIP with a folder per exam, warnings prefixed with the exam title (issue #261). */
export async function runExamsExport(
  exams: readonly { id: string; title: string }[],
  selected: Set<string>,
  progress: ExportProgress,
  reviewPrint: ReviewPrintOptions = DEFAULT_REVIEW_PRINT
): Promise<ExportResult> {
  if (exams.length === 1) return runExamExport(exams[0].id, selected, progress, reviewPrint);
  const zip = new ZipBuilder();
  const warnings: string[] = [];
  // Exams with the same date, subject, course, type and number still get a folder each.
  const folders = new Set<string>();
  for (const [i, exam] of exams.entries()) {
    const title = exam.title || translate('dashboard.examList.untitledExam');
    const step: ExportProgress = (s, done, total) => progress(translate('export.exam.steps.ofMany', { n: i + 1, total: exams.length, step: s }), done, total);
    try {
      const res = await runExamExport(exam.id, selected, step, reviewPrint); // NOSONAR: one exam at a time keeps memory bounded
      const folder = firstFree(res.fileName.replace(/\.zip$/, ''), (f) => folders.has(f));
      folders.add(folder);
      zip.merge(folder, res.zip);
      warnings.push(...res.warnings.map((w) => `${title}: ${w}`));
    } catch (err) {
      warnings.push(`${title}: ${errorText(err)}`);
    }
  }
  return { zip, fileName: `exams_${exportDateStamp()}.zip`, warnings };
}

/** The parts built from the results: grades CSV, summary and the graded scans (one render pass feeds both the single files and the combined print file). */
async function addResultParts(o: {
  zip: ZipBuilder;
  ctx: ExamContext;
  compileInput: CompileInput;
  key: CryptoKey;
  fallbackKey: CryptoKey | null;
  has: (p: ExamExportPart) => boolean;
  part: (name: TranslationKey, run: () => Promise<void>) => Promise<void>;
  progress: ExportProgress;
  warnings: string[];
  reviewPrint: ReviewPrintOptions;
}): Promise<void> {
  const { zip, ctx, has, progress } = o;
  progress(translate('export.exam.steps.results'));
  const results = await loadResults(o.compileInput);
  // Grades leave the app only once every AI suggestion is confirmed (issue #361).
  assertNoUnconfirmedAgentScores(results.scoreRecords);
  if (has('csv')) zip.add(examFileName(ctx.exam, [FILE_KIND.grades], 'csv'), buildGradesCsv(results.rows));
  if (has('summary')) {
    await o.part('export.exam.options.summary', async () => {
      progress(translate('export.exam.steps.summary'));
      zip.add(examFileName(ctx.exam, [FILE_KIND.summary], 'pdf'), await renderSummaryPdf(await summaryInput(ctx.exam, o.compileInput.allExercises, results, o.key)));
    });
  }
  if (!has('graded') && !has('gradedCombined')) return;
  const combined = has('gradedCombined') ? await pdfCollector(ctx.exam.title || 'exam', true) : null;
  o.warnings.push(...(await addGradedScans({ zip, exam: ctx.exam, results, key: o.key, fallbackKey: o.fallbackKey, progress, singleFiles: has('graded'), combined, reviewPrint: o.reviewPrint })));
  if (combined && combined.pageCount > 0) zip.add(examFileName(ctx.exam, [FILE_KIND.gradedAll], 'pdf'), await combined.save());
}

/** `manifest.json` plus one `exercises/<name>/` folder per linked exercise, read back by `archive/zipImport.ts`. Settings only: results, scans and the logo never go into a re-importable ZIP. */
async function addReimportData(zip: ZipBuilder, input: CompileInput): Promise<string[]> {
  const { exam, key } = input;
  // Every version's exercises, each once.
  const exercises = uniqueExercises(input.allExercises);
  const warnings: string[] = [];
  const structure = await examRepository.getStructure(exam.id);
  // Folders are claimed first (in order), then the exercises' files load together.
  const taken = new Set<string>();
  const folders = exercises.map((ex) => {
    const name = ex.name || ex.title || translate('exercises.untitled');
    const dir = firstFree(`exercises/${slug(name)}`, (p) => taken.has(p));
    taken.add(dir);
    return { ex, name, dir };
  });
  const entries = await Promise.all(
    folders.map(async ({ ex, name, dir }) => exerciseEntry(ex, name, dir, await addExerciseFolder(zip, ex, name, dir, key, warnings), []))
  );
  const manifest: ExamZipManifest = {
    ...manifestHeader(),
    kind: 'exam',
    exam: {
      id: exam.id,
      title: exam.title,
      testart: exam.testart,
      grade: exam.grade,
      klasse: exam.klasse,
      course: exam.course,
      datum: exam.datum,
      durationMinutes: exam.durationMinutes ?? undefined,
      readingMinutes: exam.readingMinutes ?? undefined,
      nr: exam.nr,
      fach: exam.fach,
      topic: exam.topic,
      lehrernachname: exam.lehrernachname,
      infoText: exam.infoText,
      latexPreamble: exam.latexPreamble,
      latexTemplate: exam.latexTemplate,
      gradingKey: exam.gradingKey,
      versions: versionsOf(exam),
      nameLine: exam.nameLine ?? false,
      mcCorrectionHint: exam.mcCorrectionHint ?? false,
      pageCodes: exam.pageCodes ?? false,
      printLayout: exam.printLayout ?? 'duplex',
      stickerSpots: exam.stickerSpots ?? 'cover',
      printMode: exam.printMode ?? 'stickers',
      paperStyle: exam.paperStyle ?? 'empty',
      extraPages: exam.extraPages ?? 0,
      bookletOffsetMm: exam.bookletOffsetMm ?? 0,
      digitalGrading: exam.digitalGrading !== false,
      resultsQrBox: exam.resultsQrBox ?? false,
      ...scanAidsOf(exam),
      extraNotes: exam.extraNotes ?? null,
    },
    exercises: entries,
    links: structure.links.map((l) => ({
      exerciseId: l.exerciseId,
      versionId: l.versionId,
      orderIndex: l.orderIndex ?? 1,
      mcGroupId: l.mcGroupId ?? null,
      subIndex: l.subIndex ?? null,
    })),
    mcGroups: structure.mcGroups.map((g) => ({ id: g.id, versionId: g.versionId, title: g.title, scoringText: g.scoringText, orderIndex: g.orderIndex })),
  };
  zip.add(ZIP_MANIFEST, JSON.stringify(manifest, null, 2));
  return warnings;
}

/** The LaTeX sources as their own ZIP, `main.tex` at its root, so Overleaf takes it in one upload. */
async function buildLatexZip(input: CompileInput): Promise<Uint8Array> {
  const src = await prepareExamSources(input, true);
  const latex = new ZipBuilder();
  latex.add('main.tex', stripSourceMarkers(src.angabeTex));
  latex.add('solution.tex', stripSourceMarkers(src.loesungTex));
  for (const file of mergeResources(src.resources)) latex.add(file.filename, file.content);
  if (src.logo?.file) latex.add(src.logo.file.filename, src.logo.file.content);
  await addLatexProjectFiles(latex, '');
  return latex.toBytes();
}

/** One compile input per version (a single exam: the one version, unlabelled), each bound so its sheets carry its label and breaks. */
function versionInputs(input: CompileInput, only: ReadonlySet<string> = new Set()): CompileInput[] {
  const all = versionsOf(input.exam);
  const wanted = all.filter((v) => only.has(v.id));
  return (wanted.length ? wanted : all).map((v) => {
    const bound = bindContext(input, v.id);
    return { ...bound, allExercises: input.allExercises, examItems: buildExamItems(bound.exercises, bound.mcGroups), key: input.key };
  });
}

/** One PDF set (task sheet and solution) per version; file names carry the version label. */
async function addCompiledPdfs(zip: ZipBuilder, input: CompileInput, only: ReadonlySet<string>): Promise<string[]> {
  const missing: string[] = [];
  for (const one of versionInputs(input, only)) {
    const res = await compileExamPreview(one); // NOSONAR: one version at a time
    zip.add(`pdf/${examFileName(one.exam, [FILE_KIND.exam], 'pdf')}`, res.angabe.pdfBytes);
    zip.add(`pdf/${examFileName(one.exam, [FILE_KIND.solution], 'pdf')}`, res.loesung.pdfBytes);
    missing.push(...res.missingGraphics);
  }
  if (!missing.length) return [];
  return [translate('export.exam.warnings.missingGraphics', { files: [...new Set(missing)].join(', ') })];
}

async function summaryInput(exam: ExamContext['exam'], exercises: ExerciseRecord[], results: LoadedResults, key: CryptoKey | null): Promise<SummaryInput> {
  const input = { exam, stats: results.computed.stats, totalMaxPoints: results.computed.totalMaxPoints, rows: results.rows, submissionCount: results.submissions.length };
  if (results.computed.stats.results.length > 0) return input;
  // No results left here: the kept anonymous record (issue #238) gives the summary its numbers, without a student list.
  const stored = await statisticsRepository.findByExam(exam.id, key);
  if (!stored) return input;
  const kept = snapshotRecords(stored.snapshot);
  const computed = computeExamResults(exam, exercises.length ? exercises : kept.exercises, kept.submissions, kept.scores);
  return { exam, stats: computed.stats, totalMaxPoints: computed.totalMaxPoints, rows: [], submissionCount: kept.submissions.length };
}

/** The overview results sheet on its own (the Archive tab previews and downloads it, issue #212); the ZIP's `summary.pdf` is the same document. */
export async function renderExamSummaryPdf(examId: string): Promise<Uint8Array> {
  await awaitSessionReady();
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error(translate('dashboard.sessionState.lockedTitle'));
  const ctx = await loadExamCompileContext(examId, key);
  if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
  return renderSummaryPdf(await summaryInput(ctx.exam, ctx.allExercises ?? ctx.exercises, await loadResults({ exam: ctx.exam, allExercises: ctx.allExercises ?? ctx.exercises, key }), key));
}

export type LoadedResults = Awaited<ReturnType<typeof loadResults>>;

/** Students, submissions (without scan bytes; `forEachGradedPdf` fetches each), scores and grade rows of an exam, through the repositories (so from wherever the account's mode keeps results); `rows[i]` belongs to `students[i]`. *allExercises* holds every version's links: each submission is scored on its own version's. */
export async function loadResults({ exam, allExercises: exercises = [], key }: Pick<ExamContext, 'exam' | 'allExercises'> & { key: CryptoKey | null }) {
  const [submissions, students, scoreRecords] = await Promise.all([
    submissionRepository.getByExamId(exam.id, key),
    studentRepository.getByExamId(exam.id, key),
    scoreRepository.getByExamId(exam.id, key),
  ]);
  const computed = computeExamResults(exam, exercises, submissions, scoreRecords);
  const rows = buildGradeRows(exam, students, await buildSubmissionMap(submissions, students), computed);
  return { exam, exercises, submissions, students, scoreRecords, computed, rows };
}

/** The objections per submission id; nothing is read when no review part is chosen, and a failed read becomes a warning. */
async function loadReviewItems(examId: string, key: CryptoKey, options: ReviewPrintOptions, warnings: string[]): Promise<Map<string, GradingReviewItem[]>> {
  const bySubmission = new Map<string, GradingReviewItem[]>();
  if (!anyReviewPrint(options)) return bySubmission;
  try {
    for (const rec of await reviewRepository.listByExam(examId, key)) bySubmission.set(rec.submissionId, rec.items);
  } catch (err) {
    warnings.push(translate('export.exam.warnings.failed', { part: translate('export.review.title'), error: errorText(err) }));
  }
  return bySubmission;
}

/** Renders the graded PDF of each submission (one at a time, which keeps memory bounded) and hands it to *onPdf*; a submission without a scan or a failing render becomes a warning. *only* limits it to those submission ids. */
export async function forEachGradedPdf(
  { exam, exercises, submissions, scoreRecords, computed, rows }: LoadedResults,
  key: CryptoKey,
  fallbackKey: CryptoKey | null,
  onPdf: (pdf: Uint8Array, row: GradeRow | undefined, state: GradingState, name: string) => Promise<void> | void,
  options: { only?: ReadonlySet<string>; progress?: (done: number, total: number) => void; reviewPrint?: ReviewPrintOptions } = {}
): Promise<string[]> {
  const warnings: string[] = [];
  const resultBySubmission = new Map(computed.stats.results.map((r) => [r.submissionId, r]));
  const rowBySubmission = new Map<string, GradeRow>(rows.flatMap((r) => (r.submissionId ? [[r.submissionId, r]] : [])));
  const scoresBySubmission = new Map<string, typeof scoreRecords>();
  for (const sc of scoreRecords) scoresBySubmission.set(sc.submissionId, [...(scoresBySubmission.get(sc.submissionId) ?? []), sc]);
  const chosen = options.only ? submissions.filter((sub) => options.only?.has(sub.id)) : submissions;
  // One score-box layout per version, loaded on first use.
  const boxLoads = new Map<string, Promise<ScoreBoxContext | null>>();
  const scoreBoxesOf = (versionId: string) => {
    let load = boxLoads.get(versionId);
    if (!load) {
      load = loadScoreBoxContext(exam.id, key, versionId);
      boxLoads.set(versionId, load);
    }
    return load;
  };
  const reviewPrint = options.reviewPrint ?? DEFAULT_REVIEW_PRINT;
  const reviewBySubmission = chosen.length > 0 ? await loadReviewItems(chosen[0].examId, key, reviewPrint, warnings) : new Map<string, GradingReviewItem[]>();

  for (const [i, sub] of chosen.entries()) {
    options.progress?.(i, chosen.length);
    const row = rowBySubmission.get(sub.id);
    const name = row?.studentName || row?.fallbackCode || `submission_${sub.id.slice(0, 8)}`;
    if (!sub.scanCt && !sub.hasScan) {
      warnings.push(translate('export.exam.warnings.noScan', { name }));
      continue;
    }
    try {
      // Fetched one at a time: memory stays at one scan, and an unreadable scan (a missing file answers 503) costs only this student.
      const full = sub.scanCt ? sub : await submissionRepository.getById(sub.examId, sub.id, key); // NOSONAR: one scan at a time keeps memory bounded
      if (!full?.scanCt) {
        warnings.push(translate('export.exam.warnings.noScan', { name }));
        continue;
      }
      const versionId = versionIdOf(sub, exam);
      const scoreBoxes = await scoreBoxesOf(versionId); // NOSONAR: cached per version
      const own = exercisesOfVersion(exercises, exam, versionId);
      const pdf = await renderGradedPdf(full, scoresBySubmission.get(sub.id) ?? [], key, { fallbackKey, scoreBoxes, exercises: own, studentName: row?.studentName, review: { items: reviewBySubmission.get(sub.id) ?? [], options: reviewPrint } }); // NOSONAR: one scan at a time keeps memory bounded
      await onPdf(pdf, row, gradingState(resultBySubmission.get(sub.id)), name); // NOSONAR: one scan at a time keeps memory bounded
    } catch (err) {
      warnings.push(translate('export.exam.warnings.gradedOne', { name, error: errorText(err) }));
    }
  }
  return warnings;
}

/** Moodle's "upload multiple feedback files in a zip" layout, as DiRueLei writes it (issue #209): one `Participant_<id>_assignsubmission_file_` folder per student; used by the Share page's Mebis channel (`lib/sharing/delivery.ts`). Students without a numeric id are skipped with a warning. */
export function mebisFeedbackPath(exam: ExamFileFields, name: string, participantId: string): string {
  return `Participant_${participantId}_assignsubmission_file_/${examFileName(exam, [name, participantId], 'pdf')}`;
}

/** Merging drops attachments, so a run that feeds a combined file never attaches the review, in the single files either. */
const withoutAttachment = (options: ReviewPrintOptions): ReviewPrintOptions => ({ ...options, attach: false });

/** Renders every graded scan into the ZIP's single files and/or the combined print file. */
export function addGradedScans(o: {
  zip: ZipBuilder;
  exam: ExamFileFields;
  results: LoadedResults;
  key: CryptoKey;
  fallbackKey: CryptoKey | null;
  progress: ExportProgress;
  singleFiles: boolean;
  combined: PdfCollector | null;
  reviewPrint: ReviewPrintOptions;
}): Promise<string[]> {
  return forEachGradedPdf(
    o.combined ? byStudentName(o.results) : o.results,
    o.key,
    o.fallbackKey,
    async (pdf, _row, state, name) => {
      if (o.singleFiles) o.zip.add(`graded/${examFileName(o.exam, [name, GRADED_SUFFIX[state]], 'pdf')}`, pdf);
      await o.combined?.add(pdf);
    },
    { progress: (done, total) => o.progress(translate('export.exam.steps.graded'), done, total), reviewPrint: o.combined ? withoutAttachment(o.reviewPrint) : o.reviewPrint }
  );
}

/** The results with submissions in the order of the student names (a print stack sorted like the class list). */
function byStudentName(results: LoadedResults): LoadedResults {
  const nameOf = new Map(results.rows.flatMap((r) => (r.submissionId ? [[r.submissionId, r.studentName || r.fallbackCode || '']] : [])));
  const submissions = [...results.submissions].sort((a, b) => compareText(nameOf.get(a.id), nameOf.get(b.id)));
  return { ...results, submissions };
}

/** Every graded PDF of the exam in one file, sorted by name, for printing and archiving (Archive tab, issue #212); null when no submission has a scan. Attachments do not survive the merge, so the review is never attached here. Writes the export audit entry, as the ZIP does. */
export async function renderCombinedGradedPdf(
  examId: string,
  options: { duplex?: boolean; progress?: (done: number, total: number) => void; reviewPrint?: ReviewPrintOptions } = {}
): Promise<{ pdf: Uint8Array | null; pageCount: number; warnings: string[] }> {
  await awaitSessionReady();
  const { sessionKey: key, fallbackSessionKey } = get(sessionStore);
  if (!key) throw new Error(translate('dashboard.sessionState.lockedTitle'));
  const ctx = await loadExamCompileContext(examId, key);
  if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
  await logExportAction(examId, 'PDF', key);
  const results = await loadResults({ exam: ctx.exam, allExercises: ctx.allExercises ?? ctx.exercises, key });
  assertNoUnconfirmedAgentScores(results.scoreRecords);
  const combined = await pdfCollector(ctx.exam.title || 'exam', options.duplex ?? true);
  const warnings = await forEachGradedPdf(byStudentName(results), key, fallbackSessionKey, (pdf) => combined.add(pdf), { progress: options.progress, reviewPrint: options.reviewPrint && withoutAttachment(options.reviewPrint) });
  return { pdf: combined.pageCount > 0 ? await combined.save() : null, pageCount: combined.pageCount, warnings };
}
