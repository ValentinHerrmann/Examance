/** An exam a row's exercise was part of; a deleted one has nothing to link to. */
export interface ExamRef {
  id: string;
  title: string;
  deleted: boolean;
}

export interface ExercisePerformance {
  id: string;
  /** Only a real exerciseGroupId (not the name/id fallback key), so it is safe to link. */
  groupId?: string;
  /** An exercise of the row that can be opened in the editor; none for record-only rows. */
  exerciseId?: string;
  name: string;
  topicTag?: string;
  grade?: string;
  subject?: string;
  exams: ExamRef[];
  avgScorePercent: number | null;
  flaggedProblematic: boolean;
}

export interface VariantDetail {
  exerciseId: string;
  /** False for a record-only row, which has no content to edit. */
  openable: boolean;
  variantKey: string;
  name: string;
  maxPoints: number;
  exams: ExamRef[];
  avgScorePercent: number | null;
}

export interface VariantGroupComparison {
  groupId: string;
  /** True when groupId is a real exerciseGroupId (not the name fallback), so it is safe to link. */
  groupIdIsReal?: boolean;
  groupName: string;
  topicTag?: string;
  variants: VariantDetail[];
  maxDeltaPercent: number | null;
  flaggedFairnessIssue: boolean;
}
