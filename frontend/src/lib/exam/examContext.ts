/** The exam compile context (exam, exercises, MC groups bound to one version) and its item order; pure so the agent bridge (issue #361) can use it. */
import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import { mapApiToExamRecord } from '#lib/exam/examMapping';
import type { ExamApi, ExamMcGroupApi } from '#lib/api/schemas';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { bindVersion, exercisesOfVersion, mcGroupsOfVersion } from '#lib/exam/versions';

export interface ExamItemRef {
  type: "exercise" | "mc_group";
  id: string;
}

/** Rebuilds the item order from persisted order indices; members share their group's index and are not emitted alone. */
export function buildExamItems(exs: ExerciseRecord[], groups: McGroup[]): ExamItemRef[] {
  const memberIds = new Set(groups.flatMap((g) => g.memberIds));
  const entries: { order: number; item: ExamItemRef }[] = [];

  exs.forEach((ex, idx) => {
    if (memberIds.has(ex.id)) return;
    entries.push({ order: ex.orderIndex ?? idx + 1, item: { type: "exercise", id: ex.id } });
  });

  groups.forEach((g, idx) => {
    const memberOrders = g.memberIds
      .map((id) => exs.find((e) => e.id === id)?.orderIndex)
      .filter((o): o is number => typeof o === "number");
    const order =
      g.orderIndex ??
      (memberOrders.length > 0 ? Math.min(...memberOrders) : exs.length + idx + 1);
    entries.push({ order, item: { type: "mc_group", id: g.id } });
  });

  return entries
    .map((entry, idx) => ({ ...entry, idx }))
    .sort((a, b) => a.order - b.order || a.idx - b.idx)
    .map((entry) => entry.item);
}

/** An MC group as the API (snake_case) or a stored/archived record (camelCase, members as ids or rows) carries it. */
export type McGroupWire = Pick<McGroup, 'id' | 'title'> & Partial<ExamMcGroupApi> & Partial<Omit<McGroup, 'memberIds'>> & { members?: (string | { id: string })[] };

export function mapRemoteMcGroups(rawGroups: McGroupWire[]): McGroup[] {
  return rawGroups.map((g, idx) => ({
    id: g.id,
    title: g.title,
    scoringText: (g.scoring_text ?? g.scoringText) as string,
    memberIds: (g.member_ids || g.members || []).map((m) =>
      typeof m === "string" ? m : m.id,
    ),
    orderIndex: g.order_index ?? g.orderIndex ?? idx + 1,
    versionId: g.version_id ?? g.versionId,
  }));
}

export interface ExamCompileContext {
  /** Bound to one version (`bindVersion`): its page breaks, date and printed label. */
  exam: ExamRecord;
  /** The bound version's exercises and MC groups. */
  exercises: ExerciseRecord[];
  libraryExercises: ExerciseRecord[];
  mcGroups: McGroup[];
  /** Every version's exercises and MC groups, for `bindContext` to another version. */
  allExercises?: ExerciseRecord[];
  allMcGroups?: McGroup[];
}

/** The same context bound to another version of the exam (issues #339, #348). */
export function bindContext(ctx: ExamCompileContext, versionId?: string | null): ExamCompileContext {
  const allExercises = ctx.allExercises ?? ctx.exercises;
  const allMcGroups = ctx.allMcGroups ?? ctx.mcGroups;
  return {
    ...ctx,
    exam: bindVersion(ctx.exam, versionId),
    exercises: exercisesOfVersion(allExercises, ctx.exam, versionId),
    mcGroups: mcGroupsOfVersion(allMcGroups, ctx.exam, versionId),
    allExercises,
    allMcGroups,
  };
}

/** The context of a server exam payload (`GET /exams/{id}`) plus the library, bound to *versionId*. */
export function examContextFromApi(remoteExam: ExamApi, libraryExercises: ExerciseRecord[], versionId?: string | null): ExamCompileContext {
  const exam = mapApiToExamRecord(remoteExam);
  const exercises = remoteExam.exercises.map(mapApiToExerciseRecord);
  const mcGroups = Array.isArray(remoteExam.mc_groups) ? mapRemoteMcGroups(remoteExam.mc_groups) : [];
  return bindContext({ exam, exercises, libraryExercises, mcGroups }, versionId);
}
