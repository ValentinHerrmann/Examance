/** The Exam step's content per version (issues #339, #348): splitting the exam's links by version, deriving a new version from another, and the single builder of the links payload (`PATCH /exams/{id}` replaces versions, MC groups and links wholesale). */

import type { ExamExerciseRecord, ExamMcGroupRecord, ExamRecord, ExamVersion, ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import { buildExamItems, type ExamItemRef } from '#lib/grading/omrTemplatePrep';
import { computeExamItems } from '#lib/exam/examItems';
import { prunePageBreaks } from '#lib/exam/pageBreaks';
import { versionsToApi } from '#lib/repositories/examRepository';
import { exercisesOfVersion, mcGroupsOfVersion, pickAlternateVariants, versionsOf, type VersionContent } from '#lib/exam/versions';

/** Each version's exercises, MC groups and item order, keyed by version id. */
export function splitByVersion(exam: ExamRecord, exercises: ExerciseRecord[], mcGroups: McGroup[]): Map<string, VersionContent> {
  const out = new Map<string, VersionContent>();
  for (const v of versionsOf(exam)) {
    const exs = exercisesOfVersion(exercises, exam, v.id);
    const groups = mcGroupsOfVersion(mcGroups, exam, v.id);
    out.set(v.id, { exercises: exs, mcGroups: groups, items: buildExamItems(exs, groups) });
  }
  return out;
}

/** A new version's content from *source*: every exercise swapped for an unused variant of equal points where the library has one, MC groups copied with fresh ids. */
export function deriveVersion(source: VersionContent, versionId: string, library: ExerciseRecord[], usedIds: Iterable<string>): VersionContent {
  const swap = pickAlternateVariants(source.exercises.map((ex) => ex.id), library, usedIds);
  const groupIds = new Map(source.mcGroups.map((g) => [g.id, crypto.randomUUID()]));
  const exercises = source.exercises.map((ex) => {
    const chosen = library.find((l) => l.id === swap.get(ex.id)) ?? ex;
    return {
      ...chosen,
      orderIndex: ex.orderIndex,
      subIndex: ex.subIndex,
      mcGroupId: ex.mcGroupId ? groupIds.get(ex.mcGroupId) : undefined,
      versionId,
    };
  });
  const mcGroups = source.mcGroups.map((g) => ({
    ...g,
    id: groupIds.get(g.id)!,
    memberIds: g.memberIds.map((id) => swap.get(id) ?? id),
    versionId,
  }));
  const items: ExamItemRef[] = source.items.map((item) =>
    item.type === 'mc_group' ? { ...item, id: groupIds.get(item.id) ?? item.id } : { ...item, id: swap.get(item.id) ?? item.id },
  );
  return { exercises, mcGroups, items };
}

export interface ExamLinkPayload {
  versions: ExamVersion[];
  body: { versions: unknown[]; mc_groups: unknown[]; exercise_links: unknown[] };
  mcGroupRecords: ExamMcGroupRecord[];
  examExerciseRecords: ExamExerciseRecord[];
  /** Each version's item order after dropping vanished refs. */
  items: Map<string, ExamItemRef[]>;
}

/** Single builder of the Dexie records and the server payload for every version. MC group members are emitted only under their group: listing them standalone too duplicated the (version, exercise) primary key. Breaks of removed items go with them. */
export function buildExamLinkPayload(exam: ExamRecord, contents: ReadonlyMap<string, VersionContent>): ExamLinkPayload {
  const mc_groups: unknown[] = [];
  const exercise_links: unknown[] = [];
  const mcGroupRecords: ExamMcGroupRecord[] = [];
  const examExerciseRecords: ExamExerciseRecord[] = [];
  const itemsByVersion = new Map<string, ExamItemRef[]>();
  const versions = versionsOf(exam).map((version) => {
    const content = contents.get(version.id) ?? { exercises: [], mcGroups: [], items: [] };
    const items = computeExamItems(content.items, content.exercises, content.mcGroups);
    itemsByVersion.set(version.id, items);
    const linked = new Set<string>();
    let order = 1;
    for (const item of items) {
      if (item.type === 'exercise') {
        if (linked.has(item.id)) continue;
        linked.add(item.id);
        exercise_links.push({ exercise_id: item.id, version_id: version.id, order_index: order });
        examExerciseRecords.push({ examId: exam.id, versionId: version.id, exerciseId: item.id, orderIndex: order });
        order++;
        continue;
      }
      const group = content.mcGroups.find((g) => g.id === item.id);
      if (!group) continue;
      mc_groups.push({ id: group.id, version_id: version.id, title: group.title, scoring_text: group.scoringText, order_index: order });
      mcGroupRecords.push({ id: group.id, examId: exam.id, versionId: version.id, title: group.title, scoringText: group.scoringText, orderIndex: order });
      let subIndex = 1;
      for (const exId of group.memberIds) {
        if (linked.has(exId)) continue;
        linked.add(exId);
        exercise_links.push({ exercise_id: exId, version_id: version.id, order_index: order, mc_group_id: group.id, sub_index: subIndex });
        examExerciseRecords.push({ examId: exam.id, versionId: version.id, exerciseId: exId, orderIndex: order, mcGroupId: group.id, subIndex });
        subIndex++;
      }
      order++;
    }
    return { ...version, pageBreaks: prunePageBreaks(version.pageBreaks, items.map((i) => i.id)) };
  });
  return {
    versions,
    body: { versions: versionsToApi(versions), mc_groups, exercise_links },
    mcGroupRecords,
    examExerciseRecords,
    items: itemsByVersion,
  };
}
