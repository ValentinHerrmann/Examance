/** Exam proposals from a fork back to its parent's author (issue #251, docs/dev/exam_sharing.md): what can be proposed, submit, list, review, decide. Online-only (never the offline queue); every call is `silentError`, the callers report inline. */

import type { ExamRecord } from '#lib/db/schema';
import { mapApiToExamRecord, NEW_EXAM, type ExamWire } from '#lib/exam/examMapping';
import { structureFromJson, type ExamStructureView } from '#lib/exam/examStructure';
import { errorStatus } from '#lib/utils/errorText';
import { api } from './client';
import { mapMergePreview, type ExamMergePreviewData } from './examSharing';
import { mapContributionDetail, type ContributionDetail, type ContributionStatus } from './exerciseContributions';
import type { ApiSchemas } from './schemas';

const QUIET = { silentError: true };

export interface ExamContributionSummary {
  id: string;
  direction: 'incoming' | 'outgoing';
  /** The viewer's own exam it is about (author: the original; contributor: the fork); null once that exam is gone. */
  examTitle: string | null;
  ownExamId: string | null;
  message: string | null;
  status: ContributionStatus;
  decisionNote: string | null;
  createdAt: string;
  /** Incoming: who proposed it. Outgoing: the author it was sent to. */
  counterpartEmail: string | null;
  /** Content fields, the logo or the structure are part of it. */
  headerProposed: boolean;
  /** Exercises in it. */
  partCount: number;
  /** Author only: the original changed since the contributor's last sync. */
  stale: boolean;
  /** Author only: the original is gone; the proposal can only be rejected. */
  targetGone: boolean;
  /** Author only: the exam an accepted proposal went into. */
  resultExamId: string | null;
}

export interface ExamRemovedExercise {
  /** The original's exercise. */
  sourceExerciseId: string;
  name: string | null;
}

export interface ExamContributionDetail extends ExamContributionSummary {
  /** Proposed content fields (snake_case, and `logo`). */
  fields: string[];
  /** The proposed values of `fields`; null when none is proposed. */
  header: ExamRecord | null;
  /** The proposed logo's mode when `logo` is proposed. */
  logoMode: string | null;
  proposesStructure: boolean;
  /** The proposed order, versions, MC blocks and page breaks, keyed by the original's exercise ids or `p:<part id>`; names are the caller's. */
  structure: ExamStructureView | null;
  /** Exercises of the original the proposal removes. */
  removed: ExamRemovedExercise[];
  parts: ContributionDetail[];
}

/** What an own fork could propose right now. */
export interface ExamProposable {
  sourceAvailable: boolean;
  /** Content fields (snake_case, and `logo`) that differ from the original. */
  fields: string[];
  /** Order, versions, MC blocks or page breaks differ. */
  structure: boolean;
  /** `version`: changed in the fork; `group`: added by the fork. */
  exercises: { ownExerciseId: string; kind: 'version' | 'group'; sourceExerciseId: string | null }[];
  /** Exercises of the original the fork removed. */
  removed: ExamRemovedExercise[];
}

/** The parts of a fork a proposal sends. */
export interface ExamPick {
  fields: string[];
  structure: boolean;
  exerciseIds: string[];
  removedIds: string[];
}

/** What the author takes; the merge preview gets the same. */
export interface ExamAcceptChoice {
  mode: 'in_place' | 'new_exam';
  fields: string[];
  structure: boolean;
  partIds: string[];
  removedIds: string[];
  /** Hand-merged LaTeX by part id, only where it differs from the proposal. */
  merges: Record<string, string>;
  /** In place: own exercises with scores and versions with submissions, read in the browser (hybrid results count). */
  keepExerciseIds?: string[];
  keepVersionIds?: string[];
  /** New exam: its retention date (ISO). */
  retentionUntil?: string;
}

/** The server's system note on a proposal closed because its exam was erased for good (`services/exam_contributions.py` `EXAM_ERASED_NOTE`); shown as translated text. */
export const EXAM_ERASED_NOTE = 'Closed automatically: the original exam was deleted for good.';

function toSummary(raw: ApiSchemas['ExamContributionSummary']): ExamContributionSummary {
  return {
    id: raw.id,
    direction: raw.direction,
    examTitle: raw.exam_title ?? null,
    ownExamId: raw.own_exam_id ?? null,
    message: raw.message ?? null,
    status: raw.status,
    decisionNote: raw.decision_note ?? null,
    createdAt: raw.created_at,
    counterpartEmail: raw.counterpart_email ?? null,
    headerProposed: !!raw.header_proposed,
    partCount: Number(raw.part_count ?? 0),
    stale: !!raw.stale,
    targetGone: !!raw.target_gone,
    resultExamId: raw.result_exam_id ?? null,
  };
}

const mapRemoved = (raw: ApiSchemas['ExamRemovedExercise'][] | undefined): ExamRemovedExercise[] => (raw ?? []).map((r) => ({ sourceExerciseId: String(r.source_exercise_id), name: r.name ?? null }));

export async function loadExamProposable(examId: string): Promise<ExamProposable> {
  const raw = await api.get<ApiSchemas['ExamProposable']>(`/exams/${examId}/proposable`, QUIET);
  return {
    sourceAvailable: !!raw.source_available,
    fields: (raw.fields ?? []).map(String),
    structure: !!raw.structure,
    exercises: (raw.exercises ?? []).map((e) => ({
      ownExerciseId: String(e.own_exercise_id),
      kind: e.kind,
      sourceExerciseId: e.source_exercise_id ?? null,
    })),
    removed: mapRemoved(raw.removed),
  };
}

const pickBody = (pick: ExamPick) => ({ fields: pick.fields, structure: pick.structure, exercise_ids: pick.exerciseIds, removed_ids: pick.removedIds });

/**
 * Proposes picked parts of an own fork; a newer proposal from the same fork withdraws the older one.
 * @throws ApiError 404 `ERR_EXAM_SOURCE_UNAVAILABLE`, 400 `ERR_NOT_CONTRIBUTABLE`, 429 `ERR_CONTRIBUTION_LIMIT`.
 */
export async function submitExamContribution(examId: string, pick: ExamPick, message: string): Promise<void> {
  await api.post(`/exams/${examId}/contributions`, { ...pickBody(pick), message: message.trim() || null }, QUIET);
}

/** The original as its author would get it taking every picked part; writes nothing. */
export async function contributeMergePreview(examId: string, pick: ExamPick): Promise<ExamMergePreviewData> {
  return mapMergePreview(await api.post<ApiSchemas['ExamMergePreview']>(`/exams/${examId}/contributions/merge-preview`, pickBody(pick), QUIET));
}

export async function listExamContributions(direction: 'incoming' | 'outgoing'): Promise<ExamContributionSummary[]> {
  const rows = await api.get<ApiSchemas['ExamContributionSummary'][]>(`/exam-contributions?direction=${direction}`, QUIET);
  return rows.map(toSummary);
}

/** Pending proposals: the incoming total (tab badge) and per own exam (card tag; incoming and outgoing). */
export async function loadExamContributionSummary(): Promise<{ incomingPending: number; byExam: Map<string, number> }> {
  const res = await api.get<{ incoming_pending: number; pending_by_exam?: Record<string, number> }>('/exam-contributions/summary', QUIET);
  return { incomingPending: res.incoming_pending, byExam: new Map(Object.entries(res.pending_by_exam ?? {})) };
}

export async function loadExamContribution(id: string): Promise<ExamContributionDetail> {
  const raw = await api.get<ApiSchemas['ExamContributionDetail']>(`/exam-contributions/${id}`, QUIET);
  return {
    ...toSummary(raw),
    fields: (raw.fields ?? []).map(String),
    header: raw.header ? mapApiToExamRecord({ ...raw.header, id: '' } as ExamWire) : null,
    logoMode: raw.logo_mode ?? null,
    proposesStructure: !!raw.proposes_structure,
    structure: raw.structure ? structureFromJson(raw.structure) : null,
    removed: mapRemoved(raw.removed),
    parts: (raw.parts ?? []).map(mapContributionDetail),
  };
}

/** The proposed custom logo; null when the proposal carries none. */
export async function fetchExamContributionLogo(id: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await api.getBinary(`/exam-contributions/${id}/logo`, QUIET));
  } catch (err: unknown) {
    if (errorStatus(err) === 404) return null;
    throw err;
  }
}

/** Where an exam proposal part's files are served, for `loadContributionFiles`. */
export const examPartResourcePath = (id: string, partId: string) => `/exam-contributions/${id}/parts/${partId}/resources`;

function choiceBody(choice: ExamAcceptChoice) {
  return {
    fields: choice.fields,
    structure: choice.structure,
    part_ids: choice.partIds,
    removed_ids: choice.removedIds,
    merges: Object.fromEntries(Object.entries(choice.merges).map(([partId, latex]) => [partId, { latex_body: latex }])),
  };
}

/** The original (or new exam) as accepting `choice` would leave it; writes nothing. */
export async function acceptMergePreview(id: string, choice: ExamAcceptChoice): Promise<ExamMergePreviewData> {
  return mapMergePreview(await api.post<ApiSchemas['ExamMergePreview']>(`/exam-contributions/${id}/merge-preview?mode=${choice.mode}`, choiceBody(choice), QUIET));
}

/**
 * Adopts the chosen parts in place on the original or as a new own exam; untaken parts are declined.
 * @throws ApiError 409 `ERR_CONTRIBUTION_DECIDED` or `ERR_CONTRIBUTION_TARGET_GONE`.
 */
export async function acceptExamContribution(id: string, choice: ExamAcceptChoice): Promise<ExamContributionSummary> {
  const raw = await api.post<ApiSchemas['ExamContributionSummary']>(
    `/exam-contributions/${id}/accept`,
    {
      ...choiceBody(choice),
      mode: choice.mode,
      keep_exercise_ids: choice.keepExerciseIds ?? [],
      keep_version_ids: choice.keepVersionIds ?? [],
      retention_until: choice.mode === 'new_exam' ? choice.retentionUntil : null,
      ...NEW_EXAM,
    },
    QUIET,
  );
  return toSummary(raw);
}

export async function rejectExamContribution(id: string, note: string): Promise<void> {
  await api.post(`/exam-contributions/${id}/reject`, { note: note.trim() || null }, QUIET);
}

export async function withdrawExamContribution(id: string): Promise<void> {
  await api.post(`/exam-contributions/${id}/withdraw`, undefined, QUIET);
}
