/** Sharing graded PDFs with students (issue #207, docs/dev/result_sharing.md): render in the browser, seal per student, upload ciphertext only, print the slips. Results come through the repositories, so it works in both storage modes. */

import { examOwner, listExamReviews, listResultDeliveries, listResultShares, openResultShare, revokeAllResultShares, revokeResultShare, updateResultShareContent, type ExamReviewInfo, type ResultShareInfo } from '#lib/api/resultShares';
import { joinKeys } from '#lib/crypto/pseudonymKey';
import { isLayerUnchecked } from '#lib/db/agentWritten';
import type { StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { forEachGradedPdf, loadResults } from '#lib/export/examExport';
import { shareReviewOptions, type ReviewPrintOptions } from '#lib/export/reviewPrint';
import { loadReviewPrint } from '#lib/export/reviewPrintPrefs';
import { logExportAction } from '#lib/gdpr/exportAudit';
import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
import { bindContext, buildExamItems } from '#lib/exam/examContext';
import { versionIdOf } from '#lib/exam/versions';
import { assertNoUnconfirmedAgentScores, countUnconfirmedAgentScores } from '#lib/grading/agentSuggestions';
import { compileExamPreview } from '#lib/exam/examPreview';
import { examHasWithheldCode } from '#lib/exam/examDocument';
import { translate } from '#lib/i18n';
import { formatStudentName } from '#lib/utils/studentQr';
import { buildReviewItems } from './reviewItems';
import { classStatsCount, shareClassInfo } from './classInfo';
import { stopsRun } from './delivery';
import { keepObjection } from './reviewRecord';
import { openRun, latestDeliveries, sessionKeys, type SendOptions, type ShareListing, type ShareOutcome, type ShareProgress } from './sendRun';
import { lookupSecret, openWithKey, resealShare, unwrapShareKey, type ReviewItem, type ShareHeader, type ShareLink } from './shareCrypto';

/** What the exam's send page lists: the shared listing plus what only exams offer. */
export interface ShareOverview extends ShareListing {
  examTitle: string;
  /** False when exercise texts are withheld: the solution cannot be built. */
  solutionAvailable: boolean;
  /** Fully graded papers the class statistics cover; 0 = not available (issue #413). */
  statsCount: number;
  /** Agent point suggestions not confirmed yet (issue #361): sending is greyed out while any are open. */
  unconfirmedAgentScores: number;
  /** Students whose sheet an agent marked and the teacher has yet to look through: they get no graded PDF. */
  uncheckedSheets: { submissionId: string; name: string }[];
}

export interface ShareRequest extends SendOptions {
  examId: string;
  /** Add the exam's sample solution to every student's page. */
  includeSolution: boolean;
  /** Show the grading key on every student's page (issue #413; link channels only). */
  includeGradingKey: boolean;
  /** Show the class's paper count, averages and grade distribution on every student's page (issue #413; link channels only). */
  includeStats: boolean;
  /** Objections accepted until then (issue #226); null = off. Never after the link expires. */
  reviewUntil: Date | null;
  /** What of the review the student's PDF prints (the `share` scope's remembered choice); never an attachment. */
  reviewPrint: ReviewPrintOptions;
}

async function loadExam(examId: string, key: CryptoKey) {
  const ctx = await loadExamCompileContext(examId, key);
  if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
  return ctx;
}

type ExamCtx = Awaited<ReturnType<typeof loadExam>>;

/** The context bound to a submission's version (issues #339, #348): its exercises, MC groups and solution. */
function contextOfSubmission(ctx: ExamCtx, submissions: readonly SubmissionRecord[], submissionId: string | null | undefined): ExamCtx {
  const sub = submissions.find((s) => s.id === submissionId);
  return bindContext(ctx, versionIdOf(sub ?? {}, ctx.exam));
}

const displayName = (st: StudentRecord) => formatStudentName(st.studentName) || st.fallbackCode || '?';

/** Students with their grading state, live share and delivery status, for the dialog. */
export async function loadShareOverview(examId: string): Promise<ShareOverview> {
  const { key } = await sessionKeys();
  const ctx = await loadExam(examId, key);
  const [results, shares, deliveries] = await Promise.all([loadResults({ ...ctx, key }), listResultShares(examOwner(examId)), listResultDeliveries(examOwner(examId))]);
  const keys = await joinKeys(results.students);
  const shareByKey = new Map(shares.map((s) => [s.studentKey, s]));
  const deliveryByKey = latestDeliveries(deliveries);
  const students = results.students.map((student, i) => ({
    student,
    key: keys[i],
    name: displayName(student),
    state: results.rows[i].state,
    hasSubmission: Boolean(results.rows[i].submissionId),
    submissionId: results.rows[i].submissionId ?? undefined,
    share: shareByKey.get(keys[i]),
    delivery: deliveryByKey.get(keys[i]),
  }));
  const known = new Set(keys);
  const unchecked = new Set(results.submissions.filter(isLayerUnchecked).map((s) => s.id));
  return {
    examTitle: ctx.exam.title ?? '',
    students,
    orphans: shares.filter((s) => !known.has(s.studentKey)),
    deliveries,
    solutionAvailable: !examHasWithheldCode(ctx.allExercises ?? ctx.exercises),
    statsCount: classStatsCount(results.computed),
    unconfirmedAgentScores: countUnconfirmedAgentScores(results.scoreRecords),
    uncheckedSheets: students.flatMap(({ submissionId, name }) => (submissionId && unchecked.has(submissionId) ? [{ submissionId, name }] : [])),
  };
}

/** The sample solution as a PDF, or an error the dialog shows: a requested solution is never silently left out. */
async function compileSolution(ctx: ExamCtx, key: CryptoKey, warnings: string[]): Promise<Uint8Array> {
  if (examHasWithheldCode(ctx.exercises)) throw new Error(translate('sharing.share.solutionWithheld'));
  const res = await compileExamPreview({ ...ctx, examItems: buildExamItems(ctx.exercises, ctx.mcGroups), key });
  if (res.missingGraphics.length) {
    warnings.push(translate('export.exam.warnings.missingGraphics', { files: [...new Set(res.missingGraphics)].join(', ') }));
  }
  return res.loesung.pdfBytes;
}

/** Selected students without a graded submission: nothing to share for them. */
function noSubmissionWarnings(
  students: StudentRecord[],
  rows: { submissionId?: string | null }[],
  keys: string[],
  chosen: ReadonlySet<string>
): string[] {
  return students
    .filter((_, i) => chosen.has(keys[i]) && !rows[i].submissionId)
    .map((student) => translate('sharing.errors.noSubmission', { name: displayName(student) }));
}

/** Saves a share's open objection into the grading record before the share is replaced or revoked; false (with a warning) when it cannot be read, so the old link stays. A share without a graded submission has nothing to attach it to. */
async function keptBeforeReplace(
  examId: string,
  old: ResultShareInfo,
  submissionId: string | null | undefined,
  key: CryptoKey,
  name: string,
  warnings: string[],
  rows?: readonly ExamReviewInfo[]
): Promise<boolean> {
  if (!submissionId) return true;
  try {
    await keepObjection(examId, old, submissionId, key, undefined, rows);
    return true;
  } catch (err) {
    console.warn('An objection could not be kept:', err);
    warnings.push(translate('review.warnings.keepFailed', { name }));
    return false;
  }
}

/** Shares the chosen students' graded PDFs and returns the slips to print. A student who cannot be served, or whose PDF fails, becomes a warning. */
export async function shareResults(request: ShareRequest, progress: ShareProgress): Promise<ShareOutcome> {
  const { key, fallbackSessionKey } = await sessionKeys();
  const ctx = await loadExam(request.examId, key);
  const results = await loadResults({ ...ctx, key });
  // Nothing leaves the app while an AI suggestion waits for the teacher (issue #361).
  assertNoUnconfirmedAgentScores(results.scoreRecords);
  const keys = await joinKeys(results.students);
  const owner = examOwner(request.examId);
  const chosen = results.students.flatMap((student, i) => (request.studentKeys.has(keys[i]) ? [{ student, key: keys[i], name: displayName(student), index: i }] : []));
  const run = await openRun(request, { owner, title: ctx.exam.title || translate('sharing.untitledExam'), files: ctx.exam }, chosen);
  const { warnings } = run;
  const reachable = new Set(run.reachable.map((r) => r.key));
  const bySubmission = new Map<string, (typeof chosen)[number]>();
  for (const c of chosen) {
    const submissionId = results.rows[c.index].submissionId;
    if (submissionId && reachable.has(c.key)) bySubmission.set(submissionId, c);
  }
  warnings.push(...noSubmissionWarnings(results.students, results.rows, keys, request.studentKeys));

  // Before anything is uploaded: a failed compile ends the run with nothing shared. One solution per version the chosen students wrote.
  const solutions = new Map<string, Uint8Array>();
  if (request.includeSolution && !run.sendsPdf) {
    progress('solution');
    for (const submissionId of bySubmission.keys()) {
      const versionCtx = contextOfSubmission(ctx, results.submissions, submissionId);
      const versionId = versionCtx.exam.boundVersionId ?? '';
      if (!solutions.has(versionId)) solutions.set(versionId, await compileSolution(versionCtx, key, warnings)); // NOSONAR: one compile per version, in turn
    }
  }

  // Class info goes only into link shares, never into a delivered PDF.
  const classChoice = { includeGradingKey: request.includeGradingKey && !run.sendsPdf, includeStats: request.includeStats && !run.sendsPdf };
  const scoresBySubmission = new Map<string, typeof results.scoreRecords>();
  for (const sc of results.scoreRecords) scoresBySubmission.set(sc.submissionId, [...(scoresBySubmission.get(sc.submissionId) ?? []), sc]);
  // A student's current link is kept and sealed again (issue #310); its open objection is also saved into the grading first.
  const threads = [...run.current.values()].some((s) => s.reviewSubmittedAt || s.reviewRepliedAt) ? new Map((await listExamReviews(request.examId)).map((r) => [r.shareId, r])) : new Map<string, ExamReviewInfo>();
  await logExportAction(request.examId, 'SHARE', key);
  warnings.push(
    ...(await forEachGradedPdf(
      results,
      key,
      fallbackSessionKey,
      async (pdf, row) => {
        const recipient = row?.submissionId ? bySubmission.get(row.submissionId) : undefined;
        if (!recipient) return;
        const versionCtx = contextOfSubmission(ctx, results.submissions, row?.submissionId);
        await run.serve(recipient, pdf, {
          header: shareClassInfo(ctx.exam.gradingKey, results.computed, versionCtx.exam.boundVersionId, classChoice),
          solution: solutions.get(versionCtx.exam.boundVersionId ?? ''),
          items: () => buildReviewItems(versionCtx.exercises, versionCtx.mcGroups, scoresBySubmission.get(row?.submissionId ?? '') ?? []),
          threads,
          beforeKeep: (old) => keptBeforeReplace(request.examId, old, row?.submissionId, key, recipient.name, warnings, [...threads.values()]),
        });
      },
      { only: new Set(bySubmission.keys()), progress: (done, total) => progress(run.loopPhase, done, total), reviewPrint: shareReviewOptions(request.reviewPrint), stopOn: stopsRun }
    ))
  );
  progress(run.loopPhase, bySubmission.size, bySubmission.size);
  return run.finish(progress);
}

/** What a republish did: the link (for the reply mail), the student's record, and the items as they were published before and are now. */
export interface Republished {
  link: ShareLink;
  contentKey: Uint8Array;
  student: StudentRecord;
  examTitle: string;
  before: ReviewItem[];
  after: ReviewItem[];
}

/** Re-renders one student's graded PDF with the current scores and the review notes and re-seals it under the same link (issue #226). The sample solution of the original is carried over; *beforeRender* runs once the old and new items are known, before the PDF is drawn (the reply flow saves its record there so the PDF prints it). */
export async function republishShare(
  examId: string,
  share: ResultShareInfo,
  options: { beforeRender?: (change: { before: ReviewItem[]; after: ReviewItem[] }) => Promise<void> } = {}
): Promise<Republished> {
  if (!share.updatable || !share.wrappedKey) throw new Error(translate('review.errors.notUpdatable'));
  const { key, fallbackSessionKey } = await sessionKeys();
  const ctx = await loadExam(examId, key);
  const results = await loadResults({ ...ctx, key });
  assertNoUnconfirmedAgentScores(results.scoreRecords);
  const keys = await joinKeys(results.students);
  const index = keys.indexOf(share.studentKey);
  const submissionId = results.rows[index]?.submissionId;
  if (index < 0 || !submissionId) throw new Error(translate('review.errors.noSubmission'));

  const { link, contentKey } = await unwrapShareKey(share.id, share.wrappedKey);
  const current = await openResultShare(share.id, await lookupSecret(link));
  const opened = await openWithKey(share.id, contentKey, current.sealed);
  const before = opened.header.items ?? [];
  // The header's points are about to be overwritten: record the objection with the points it was made against.
  await keepObjection(examId, share, submissionId, key, { contentKey, items: before });
  const versionCtx = contextOfSubmission(ctx, results.submissions, submissionId);
  const after = share.reviewUntil ? buildReviewItems(versionCtx.exercises, versionCtx.mcGroups, results.scoreRecords.filter((sc) => sc.submissionId === submissionId)) : [];
  await options.beforeRender?.({ before, after });

  let graded: Uint8Array | undefined;
  const onPdf = (pdf: Uint8Array) => {
    graded = pdf;
  };
  const warnings = await forEachGradedPdf(results, key, fallbackSessionKey, onPdf, { only: new Set([submissionId]), reviewPrint: shareReviewOptions(loadReviewPrint('share')) });
  if (!graded) throw new Error(warnings[0] ?? translate('review.errors.noSubmission'));
  // The class statistics stay as sealed at sharing, so classmates' pages never disagree after one student's regrade.
  const { items: _old, ...rest } = opened.header;
  const header: ShareHeader = share.reviewUntil ? { ...rest, items: after } : rest;
  await updateResultShareContent(examId, share.id, await resealShare(share.id, contentKey, header, { graded, solution: opened.documents.solution }));
  return { link, contentKey, student: results.students[index], examTitle: ctx.exam.title ?? '', before, after };
}

/** Revokes shares (or all of the exam's, with *all*); an open objection of each is kept in grading first, and a share whose objection cannot be read is left alone with a warning. */
export async function revokeShares(examId: string, shares: readonly ResultShareInfo[], all = false): Promise<string[]> {
  const warnings: string[] = [];
  const skipped = new Set<string>();
  const withObjection = shares.filter((share) => share.reviewSubmittedAt);
  if (withObjection.length > 0) {
    const { key } = await sessionKeys();
    const results = await loadResults({ ...(await loadExam(examId, key)), key });
    const keys = await joinKeys(results.students);
    const rows = await listExamReviews(examId);
    for (const share of withObjection) {
      const i = keys.indexOf(share.studentKey);
      const submissionId = results.rows[i]?.submissionId;
      if (!submissionId) continue;
      try {
        await keepObjection(examId, share, submissionId, key, undefined, rows); // NOSONAR: a handful of objections, kept one after another
      } catch (err) {
        console.warn('An objection could not be kept:', err);
        skipped.add(share.id);
        warnings.push(translate('review.warnings.keepFailed', { name: displayName(results.students[i]) }));
      }
    }
  }
  const owner = examOwner(examId);
  if (all && skipped.size === 0) await revokeAllResultShares(owner);
  else for (const share of shares.filter((s) => !skipped.has(s.id))) await revokeResultShare(owner, share.id); // NOSONAR: sequential on purpose
  return warnings;
}
