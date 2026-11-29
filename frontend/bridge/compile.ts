/** Compiling for the agent: the app's own document builders, then the local WASM engine, the server only when the engine itself fails and the token may (`compile:server`). Answers errors and a log excerpt; the PDF only as a file when asked. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { exerciseSources } from '#lib/latex/documentBuilder';
import { examHasWithheldCode, examLatexSources } from '#lib/exam/examDocument';
import { buildExamItems, examContextFromApi } from '#lib/exam/examContext';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { findVersion } from '#lib/exam/versions';
import type { LatexPackageEntry } from '#lib/latex/packages';
import type { ExerciseRecord } from '#lib/db/schema';
import type { Api } from './api';
import { within } from './cache';
import type { BridgeConfig } from './config';
import type { EngineFile, LocalEngine } from './engine';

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
  const files: EngineFile[] = [];
  for (const id of exerciseIds) {
    const rows = await api.get<{ id: string; filename: string }[]>(`/exercises/${encodeURIComponent(id)}/resources`); // NOSONAR: owners one at a time
    for (const row of rows) {
      const { bytes } = await api.bytes(`/exercises/${encodeURIComponent(id)}/resources/${encodeURIComponent(row.id)}`); // NOSONAR: files one at a time
      files.push({ filename: row.filename, content: bytes });
    }
  }
  return files;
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
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const res = await api.bytes(`/compile/latex/jobs/${encodeURIComponent(jobId)}`); // NOSONAR: polled in turn
    if (res.status !== 202) return res.bytes;
  }
  throw new Error('The server compile timed out.');
}

/** A PDF path the agent asked for, kept to `.pdf` files under the working directory or the cache, so a misled agent cannot overwrite other files. */
function pdfTarget(config: BridgeConfig, target: string): string {
  const full = path.resolve(target);
  const inside = [process.cwd(), config.cacheDir].some((root) => within(root, full) === full);
  if (!inside || path.extname(full).toLowerCase() !== '.pdf') throw new Error(`pdf_path must be a .pdf file under ${process.cwd()} or ${config.cacheDir}.`);
  return full;
}

async function savePdf(config: BridgeConfig, pdf: Uint8Array, name: string, target?: string): Promise<string> {
  const file = target ? pdfTarget(config, target) : path.join(config.cacheDir, 'out', `${name.replaceAll(/[^\w.-]+/g, '_').slice(0, 80) || 'document'}.pdf`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, pdf);
  return file;
}

async function run(deps: CompileDeps, latex: string, resources: EngineFile[], opts: { session: string; name: string; examId: string | null; savePdf?: boolean; pdfPath?: string }): Promise<CompileOutcome> {
  let pdf: Uint8Array;
  let engine: CompileOutcome['engine'] = 'local';
  let note: string | undefined;
  try {
    const answer = await deps.engine.compile(latex, resources, opts.session);
    if (!answer.success) return { success: false, engine, error: answer.error, log_tail: answer.log.slice(-LOG_TAIL) };
    pdf = answer.pdfBytes;
    if (answer.missingGraphics.length) note = `Missing graphics: ${answer.missingGraphics.join(', ')}`;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (!deps.serverAllowed) return { success: false, engine, error: `The local LaTeX engine failed: ${reason}` };
    try {
      pdf = await onServer(deps.api, latex, resources, opts.examId);
    } catch (serverErr) {
      return { success: false, engine: 'server', error: serverErr instanceof Error ? serverErr.message : String(serverErr) };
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
  const sources = exerciseSources(input.name ?? exercise?.name ?? '', body, deps.packages());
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
  const remote = await deps.api.get<any>(`/exams/${encodeURIComponent(input.examId)}`);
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
