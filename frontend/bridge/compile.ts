/** Compiling for the agent: the app's own document builders, then the local WASM engine, the server only when the engine itself fails and the token may (`compile:server`). Answers errors and a log excerpt; the PDF only as a file when asked. */
import path from 'node:path';
import { exerciseSources } from '#lib/latex/documentBuilder';
import { examHasWithheldCode, examLatexSources } from '#lib/exam/examDocument';
import { buildExamItems, examContextFromApi } from '#lib/exam/examContext';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { findVersion } from '#lib/exam/versions';
import type { LatexPackageEntry } from '#lib/latex/packages';
import type { ExamApi } from '#lib/api/schemas';
import type { ExerciseRecord } from '#lib/db/schema';
import type { Api } from './api';
import type { BridgeConfig } from './config';
import type { EngineFile, LocalEngine } from './engine';
import { checkNewFile, writeLocalFile } from './files';
import { sleep } from '#lib/utils/sleep';
import { errorText } from '#lib/utils/errorText';

const LOG_TAIL = 4000;
const LOGO_NAMES: Record<string, string> = { 'image/png': 'examance-logo.png', 'image/jpeg': 'examance-logo.jpg' };

export interface CompileOutcome {
  success: boolean;
  engine: 'local' | 'server';
  error?: string;
  log_tail?: string;
  missing_graphics?: string[];
  pdf_path?: string;
  note?: string;
}

export interface CompileDeps {
  api: Api;
  config: BridgeConfig;
  engine: LocalEngine;
  packages: () => readonly LatexPackageEntry[];
  serverAllowed: boolean;
}

/** The resource files of *exerciseIds*, flat as the compiler expects them (`lib/latex/resources.ts`). */
async function resourcesOf(api: Api, exerciseIds: readonly string[]): Promise<EngineFile[]> {
  const perExercise = await Promise.all(
    exerciseIds.map(async (id) => {
      const rows = await api.get<{ id: string; filename: string }[]>(`/exercises/${encodeURIComponent(id)}/resources`);
      return Promise.all(rows.map(async (row) => ({ filename: row.filename, content: (await api.bytes(`/exercises/${encodeURIComponent(id)}/resources/${encodeURIComponent(row.id)}`)).bytes })));
    }),
  );
  return perExercise.flat();
}

/** The logo an exam prints, or none (404) — a compile never fails over the logo, as in the app. */
async function examLogo(api: Api, examId: string): Promise<EngineFile | null> {
  try {
    const { bytes, type } = await api.bytes(`/exams/${encodeURIComponent(examId)}/logo/file`);
    return { filename: LOGO_NAMES[(type ?? '').split(';')[0]] ?? 'examance-logo.pdf', content: bytes };
  } catch {
    return null;
  }
}

async function onServer(api: Api, latex: string, resources: EngineFile[], examId: string | null): Promise<Uint8Array> {
  const { job_id: jobId } = await api.post<{ job_id: string }>('/compile/latex/jobs', {
    latex,
    resources: resources.map((r) => ({ filename: r.filename, content_b64: Buffer.from(r.content).toString('base64') })),
    resource_exercise_ids: [],
    logo_exam_id: examId,
    account_logo: false,
    return_aux: false,
  });
  const deadline = Date.now() + 11 * 60_000;
  while (Date.now() < deadline) {
    await sleep(1000);
    const res = await api.bytes(`/compile/latex/jobs/${encodeURIComponent(jobId)}`); // NOSONAR: polled in turn
    if (res.status !== 202) return res.bytes;
  }
  throw new Error('The server compile timed out.');
}

async function savePdf(config: BridgeConfig, pdf: Uint8Array, name: string, target?: string): Promise<string> {
  if (target) return writeLocalFile(config, target, ['.pdf'], 'pdf_path', pdf);
  const file = path.join(config.cacheDir, 'out', `${name.replaceAll(/[^\w.-]+/g, '_').slice(0, 80) || 'document'}.pdf`);
  return writeLocalFile(config, file, ['.pdf'], 'pdf_path', pdf, { overwrite: true });
}

/** Refuses a taken or unusable `pdf_path` before the compile starts. */
async function checkPdfPath(config: BridgeConfig, target: string): Promise<void> {
  try {
    await checkNewFile(config, target, ['.pdf'], 'pdf_path');
  } catch (err: unknown) {
    throw new Error(`${errorText(err)} Nothing was compiled; save_pdf without pdf_path replaces its own file each time.`);
  }
}

async function run(deps: CompileDeps, latex: string, resources: EngineFile[], opts: { session: string; name: string; examId: string | null; savePdf?: boolean; pdfPath?: string }): Promise<CompileOutcome> {
  if (opts.pdfPath) await checkPdfPath(deps.config, opts.pdfPath);
  let pdf: Uint8Array;
  let engine: CompileOutcome['engine'] = 'local';
  let note: string | undefined;
  try {
    const answer = await deps.engine.compile(latex, resources, opts.session);
    if (!answer.success) return { success: false, engine, error: answer.error, log_tail: answer.log.slice(-LOG_TAIL) };
    pdf = answer.pdfBytes;
    if (answer.missingGraphics.length) note = `Missing graphics: ${answer.missingGraphics.join(', ')}`;
  } catch (err) {
    const reason = errorText(err);
    if (!deps.serverAllowed) return { success: false, engine, error: `The local LaTeX engine failed: ${reason}` };
    try {
      pdf = await onServer(deps.api, latex, resources, opts.examId);
    } catch (serverErr) {
      return { success: false, engine: 'server', error: errorText(serverErr) };
    }
    engine = 'server';
    note = `Compiled on the server because the local engine failed: ${reason}`;
  }
  const out: CompileOutcome = { success: true, engine, note };
  if (opts.savePdf || opts.pdfPath) out.pdf_path = await savePdf(deps.config, pdf, opts.name, opts.pdfPath);
  return out;
}

export async function compileExercise(deps: CompileDeps, input: { exerciseId?: string; latexBody?: string; name?: string; solution?: boolean; savePdf?: boolean; pdfPath?: string }): Promise<CompileOutcome> {
  let exercise: ExerciseRecord | null = null;
  if (input.exerciseId) exercise = mapApiToExerciseRecord(await deps.api.get(`/exercises/${encodeURIComponent(input.exerciseId)}`));
  const body = input.latexBody ?? exercise?.latexBody ?? '';
  if (!body.trim()) return { success: false, engine: 'local', error: 'Nothing to compile: give exercise_id or latex_body.' };
  const sources = exerciseSources(input.name ?? exercise?.name ?? '', body, deps.packages(), exercise?.latexTitle === true);
  const resources = exercise ? await resourcesOf(deps.api, [exercise.id]) : [];
  return run(deps, input.solution ? sources.loesungTex : sources.angabeTex, resources, {
    session: `exercise:${exercise?.id ?? 'draft'}:${input.solution ? 'loesung' : 'angabe'}`,
    name: sources.name,
    examId: null,
    savePdf: input.savePdf,
    pdfPath: input.pdfPath,
  });
}

export async function compileExam(deps: CompileDeps, input: { examId: string; version?: string; solution?: boolean; savePdf?: boolean; pdfPath?: string }): Promise<CompileOutcome> {
  const remote = await deps.api.get<ExamApi>(`/exams/${encodeURIComponent(input.examId)}`);
  const plain = examContextFromApi(remote, []);
  const versionId = input.version ? findVersion(plain.exam, input.version).id : null;
  const ctx = examContextFromApi(remote, [], versionId);
  // MC group members outside the exam's own rows are read one by one, as the app reads them from the library.
  const known = new Set((ctx.allExercises ?? ctx.exercises).map((e) => e.id));
  const missing = [...new Set(ctx.mcGroups.flatMap((g) => g.memberIds))].filter((id) => !known.has(id));
  const libraryExercises: ExerciseRecord[] = [];
  for (const id of missing) libraryExercises.push(mapApiToExerciseRecord(await deps.api.get(`/exercises/${encodeURIComponent(id)}`))); // NOSONAR: few members, in turn
  if (examHasWithheldCode(ctx.exercises)) return { success: false, engine: 'local', error: 'This exam was imported without its LaTeX (results only) and cannot be compiled.' };
  const examItems = buildExamItems(ctx.exercises, ctx.mcGroups);
  const { angabeTex, loesungTex } = examLatexSources({ ...ctx, libraryExercises, examItems }, deps.packages());
  const owners = [...ctx.exercises.map((e) => e.id), ...libraryExercises.map((e) => e.id)];
  const resources = await resourcesOf(deps.api, [...new Set(owners)]);
  const logo = await examLogo(deps.api, ctx.exam.id);
  return run(deps, input.solution ? loesungTex : angabeTex, logo ? [...resources, logo] : resources, {
    session: `exam:${ctx.exam.id}:${versionId ?? ''}:${input.solution ? 'loesung' : 'angabe'}`,
    name: `${ctx.exam.title || 'exam'}${input.solution ? '-solution' : ''}`,
    examId: ctx.exam.id,
    savePdf: input.savePdf,
    pdfPath: input.pdfPath,
  });
}
