/** Exam tools (`exams:read`, `exams:write`): metadata and the exercise order per version, built with the app's own link builder (`buildExamLinkPayload`); there is no exam delete, since it takes results with it. */
import { z } from 'zod';
import { mapApiToExamRecord, NEW_EXAM } from '#lib/exam/examMapping';
import { buildExamItems, mapRemoteMcGroups, type ExamItemRef } from '#lib/exam/examContext';
import { buildExamLinkPayload, splitByVersion } from '#lib/exam/versionContent';
import { findVersion, versionsOf } from '#lib/exam/versions';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { defaultRetentionUntil } from '#lib/exam/retention';
import type { ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import { answer, has, idPart, type ToolContext } from './common';

const metadata = {
  title: z.string().min(1).max(500).optional(),
  testart: z.string().max(100).optional().describe('Kind of test as printed, e.g. "Schulaufgabe", "Kurzarbeit".'),
  fach: z.string().max(100).optional().describe('Subject as printed.'),
  klasse: z.string().max(50).optional().describe('Class, e.g. "9b".'),
  grade: z.string().max(50).optional(),
  datum: z.string().max(100).optional().describe('Date as printed, e.g. "12.03.2027".'),
  duration_minutes: z.number().int().min(1).max(1440).optional(),
  topic: z.string().max(200).optional(),
  nr: z.string().max(10).optional(),
};

/** One exam for the agent: metadata, versions and per version the items in order. */
function examView(remote: any) {
  const exam = mapApiToExamRecord(remote);
  const exercises: ExerciseRecord[] = (remote.exercises ?? []).map(mapApiToExerciseRecord);
  const groups = Array.isArray(remote.mc_groups) ? mapRemoteMcGroups(remote.mc_groups) : [];
  const contents = splitByVersion(exam, exercises, groups);
  return {
    id: exam.id,
    title: exam.title,
    testart: exam.testart,
    fach: exam.fach,
    klasse: exam.klasse,
    datum: exam.datum,
    duration_minutes: exam.durationMinutes,
    versions: versionsOf(exam).map((v) => ({
      id: v.id,
      label: v.label,
      kind: v.kind,
      items: (contents.get(v.id)?.items ?? []).map((item) => describeItem(item, exercises, groups)),
    })),
  };
}

function describeItem(item: ExamItemRef, exercises: ExerciseRecord[], groups: McGroup[]) {
  if (item.type === 'exercise') {
    const ex = exercises.find((e) => e.id === item.id);
    return { exercise_id: item.id, name: ex?.name, max_points: ex?.maxPoints };
  }
  const group = groups.find((g) => g.id === item.id);
  return { mc_group: { id: item.id, title: group?.title, scoring_text: group?.scoringText, exercise_ids: group?.memberIds ?? [] } };
}

const itemSchema = z.union([
  z.object({ exercise_id: z.string() }),
  z.object({ mc_group: z.object({ title: z.string().min(1), scoring_text: z.string().optional(), exercise_ids: z.array(z.string()).min(1) }) }),
]);

/** Replaces one version's items and sends every version's links, as the Exam step saves them. */
async function setItems(ctx: ToolContext, examId: string, version: string | undefined, items: z.infer<typeof itemSchema>[]) {
  const remote = await ctx.api.get<any>(`/exams/${idPart(examId)}`);
  const exam = mapApiToExamRecord(remote);
  const all: ExerciseRecord[] = (remote.exercises ?? []).map(mapApiToExerciseRecord);
  const groups = Array.isArray(remote.mc_groups) ? mapRemoteMcGroups(remote.mc_groups) : [];
  const contents = splitByVersion(exam, all, groups);
  const target = findVersion(exam, version).id;
  const byId = new Map(all.map((e) => [e.id, e]));
  const wanted = items.flatMap((i) => ('exercise_id' in i ? [i.exercise_id] : i.mc_group.exercise_ids));
  for (const id of new Set(wanted)) {
    if (!byId.has(id)) byId.set(id, mapApiToExerciseRecord(await ctx.api.get(`/exercises/${idPart(id)}`))); // NOSONAR: new exercises one at a time
  }
  const mcGroups: McGroup[] = [];
  const exercises: ExerciseRecord[] = [];
  const refs: ExamItemRef[] = [];
  for (const item of items) {
    if ('exercise_id' in item) {
      exercises.push({ ...byId.get(item.exercise_id)!, versionId: target });
      refs.push({ type: 'exercise', id: item.exercise_id });
      continue;
    }
    const id = crypto.randomUUID();
    mcGroups.push({ id, title: item.mc_group.title, scoringText: item.mc_group.scoring_text ?? '', memberIds: item.mc_group.exercise_ids, versionId: target });
    for (const memberId of item.mc_group.exercise_ids) exercises.push({ ...byId.get(memberId)!, versionId: target, mcGroupId: id });
    refs.push({ type: 'mc_group', id });
  }
  contents.set(target, { exercises, mcGroups, items: refs.length ? refs : buildExamItems(exercises, mcGroups) });
  const payload = buildExamLinkPayload(exam, contents);
  return examView(await ctx.api.patch(`/exams/${idPart(examId)}`, payload.body));
}

export function registerExamTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  if (has(ctx, 'exams:read')) {
    server.registerTool(
      'exams_list',
      { title: 'List exams', description: "The teacher's exams (id, title, class, date).", annotations: { readOnlyHint: true } },
      () => answer(ctx, async () => (await api.get<any[]>('/exams')).map((e) => ({ id: e.id, title: e.title, klasse: e.klasse, fach: e.fach, datum: e.datum, archived: !!e.archived_at }))),
    );
    server.registerTool(
      'exam_get',
      { title: 'Get an exam', description: 'Metadata, versions and each version’s exercises and MC groups in print order.', inputSchema: { exam_id: z.string() }, annotations: { readOnlyHint: true } },
      ({ exam_id }) => answer(ctx, async () => examView(await api.get(`/exams/${idPart(exam_id)}`))),
    );
  }
  if (!has(ctx, 'exams:write')) return;
  server.registerTool(
    'exam_create',
    { title: 'Create an exam', description: 'A new, empty exam; add exercises with exam_set_exercises. Print layout and students are set in the app.', inputSchema: { ...metadata, title: z.string().min(1).max(500) } },
    (args) =>
      answer(ctx, async () => {
        const body = { ...NEW_EXAM, ...args, id: crypto.randomUUID(), retention_until: defaultRetentionUntil() };
        return examView(await api.post('/exams', body));
      }),
  );
  server.registerTool(
    'exam_update',
    { title: 'Update exam details', description: 'Changes only the given details of an exam.', inputSchema: { exam_id: z.string(), ...metadata } },
    ({ exam_id, ...changes }) =>
      answer(ctx, async () => {
        const body = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
        if (Object.keys(body).length === 0) throw new Error('Nothing to change.');
        return examView(await api.patch(`/exams/${idPart(exam_id)}`, body));
      }),
  );
  server.registerTool(
    'exam_set_exercises',
    {
      title: 'Set the exercises of an exam',
      description: 'Replaces the exercises of one exam version (default: the first) with the given list, in print order. An item is an exercise or an MC block of several multiple-choice exercises. Other versions stay as they are.',
      inputSchema: { exam_id: z.string(), version: z.string().optional().describe('Version id or label, e.g. "B".'), items: z.array(itemSchema) },
    },
    ({ exam_id, version, items }) => answer(ctx, () => setItems(ctx, exam_id, version, items)),
  );
}
