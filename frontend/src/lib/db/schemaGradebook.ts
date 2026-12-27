import type { MaybeUndecryptable } from './decryptGuard';
import type { GradingKeyConfig } from './schema';

/** The course's grading scale (issue #375): grades 1–6 (Sek I) or 0–15 points (Oberstufe). */
export type CourseScale = 'grades' | 'points15';

/** How a grade item is marked: the course's scale, grades or points explicitly, raw points out of `maxPoints` (converted through a grading key) or the scheme's symbols. */
export type GradeItemScale = 'course' | 'grades' | 'points15' | 'raw' | 'symbols';

/** A symbol mark (++, +, o, -) and what it counts in the course scale; null = a note that never counts. */
export interface GradeSymbol {
  symbol: string;
  value: number | null;
  /** Points of the symbol in a points-mode participation scheme (issue #389). */
  points?: number;
}

export interface GradeCategory {
  id: string;
  name: string;
  /** Relative weight against the other categories (2:1, 50:50, …). */
  weight: number;
  /** Written exams of the course land here by default. */
  examDefault?: boolean;
}

/** A term (Halbjahr) of the school year, starting on `start` (MM-DD) and running until the next term starts. */
export interface GradeTerm {
  id: string;
  name: string;
  start: string;
  /** The course's school year the term starts in (issue #408): 0 = first, absent = 0; an Oberstufe course has 1 for its last two half-years. */
  yearOffset?: number;
}

/** A course's grading structure (issue #375, `lib/gradebook/schemes.ts`), sealed with the course details. */
export interface GradingScheme {
  /** The built-in template it started from (`custom` once nothing matches). */
  templateId: string;
  scale: CourseScale;
  /** Grades 1–6 may carry tendencies (2+, 2-); they only show and count as the whole grade. */
  tendencies: boolean;
  symbols: GradeSymbol[];
  categories: GradeCategory[];
  terms: GradeTerm[];
  /** Also show the whole-year average (Sek I: Jahreszeugnis). */
  yearAverage: boolean;
  /** How participation notes suggest a grade (issue #389); absent = the mean of valued notes. */
  participation?: ParticipationCalc;  /** Overall average that flags a student as at risk in the table (at or worse than it); absent = grade 4.5 / below 5 points (`riskThresholdOf`). */
  riskThreshold?: number;
}

/** One step of a points-mode participation scheme: a points sum of at least `minPoints` suggests `value` on the course scale. */
export interface ParticipationThreshold {
  minPoints: number;
  value: number;
}

/** Calculation of the participation suggestion (issue #389, `lib/participation/notes.ts`). */
export interface ParticipationCalc {
  calc: 'mean' | 'points';
  /** Points mode only. */
  thresholds?: ParticipationThreshold[];
  /** Grades may also be logged directly as notes; off by default, so the quick sheet offers only the symbols. */
  grades?: boolean;
}

/** A participation period of an `oral` item (issue #389): it collects the course's notes dated from `from` to `to` (ISO dates, inclusive). */
export interface ParticipationRange {
  from: string;
  to: string;
  /** Optional minimum number of notes before a suggestion counts as enough. */
  minEntries?: number;
}

/** The visual tendency of a grade 1–6 (2+, 2-); averages ignore it. */
export type GradeTendency = '+' | '-';

export type GradeItemType = 'oral' | 'presentation' | 'project' | 'abfrage' | 'practical' | 'other' | 'collected' | 'exam' | 'final';

/** A team of a presentation or project; a team grade is copied to its members, who can each be changed. */
export interface GradeTeam {
  id: string;
  name: string;
  memberIds: string[];
}

/** One talk of a sheet use's plan (issue #387): a group, or a student presenting alone; the plan's order is the order of the day. */
export interface SheetSlot {
  id: string;
  teamId?: string;
  studentId?: string;
  /** ISO date. */
  date?: string;
  topic?: string;
  /** The team's answer to the teacher's question on the sign-up link (issue #434). */
  note?: string;
}

/** How a criterion is scored in a team (issue #387): once for the team and locked, per student only, or once for the team with per-student changes. */
export type RubricTeamMode = 'common' | 'individual' | 'commonDeviation';

/** One row of a criterion sheet: a criterion, or a comment row with free text and an optional score. */
export interface RubricRow {
  id: string;
  kind: 'criterion' | 'comment';
  title: string;
  description?: string;
  /** Points mode: what each level means (index = level index). */
  levelTexts?: string[];
  /** Points mode: multiplies the level; negative = a deduction. Absent = 1. */
  factor?: number;
  /** Grades mode: weight in the average. Absent = 1. */
  weight?: number;
  /** Comment rows: whether they carry a score that counts like a criterion. */
  scored?: boolean;
  teamMode?: RubricTeamMode;
  /** Points mode: the level that counts as full marks (higher ones are bonus). Absent = the highest level with a text (`rowMaxLevel`). */
  maxLevel?: number;
}

export interface RubricSection {
  id: string;
  title: string;
  /** Overrides the team mode of every row in it. */
  teamMode?: RubricTeamMode;
  rows: RubricRow[];
}

/** One grade a sheet produces ("1. Note"); each becomes its own gradebook item. */
export interface RubricGrade {
  id: string;
  title: string;
  sections: RubricSection[];
}

/** A criterion sheet's content (issue #387, docs/dev/criterion_sheets.md): plaintext in the account library, sealed as a snapshot on the grade items that use it. */
export interface RubricContent {
  /** points: Σ level × factor through the item's grading key; grades: weighted mean of criterion grades. */
  mode: 'points' | 'grades';
  /** Points mode: the levels a criterion can get, ascending (e.g. 0–3). */
  levels?: number[];
  intro?: string;
  /** Absent = on: printed sheets tag criteria whose team mode is not the default. Stored only as `false`. */
  showTeamModes?: boolean;
  grades: RubricGrade[];
}

/** The sheet snapshot on a grade item and which of its grades the item is. */
export interface GradeItemRubric {
  sheetId: string;
  sheetName: string;
  content: RubricContent;
  gradeId: string;
  /** Rows whose weight (grades) or factor (points) was set for this use (#437); a resync keeps them unless asked. */
  adjusted?: string[];
}

/** One student's value on one row of a criterion sheet. */
export interface RubricCell {
  value?: number;
  text?: string;
  /** Set while the value is the copy of this team's. */
  fromTeam?: string;
  /** Kept from before a sheet change made it invalid (level gone, mode switched; #437): stored, shown, counted nowhere; the next write of the row replaces it. */
  dormant?: true;
}

/** What a compensation rule of a collected grade does to one part (issue #443): the share of its maximum that still counts, whether its points count, and whether it counts only when it helps the student. */
export interface CollectedAction {
  /** 0..1: 1 counts the whole maximum, 0.5 half of it, 0 none. */
  maxShare: number;
  keepPoints: boolean;
  /** Counts only when the part's percentage beats the student's percentage over the other parts; otherwise it drops out. */
  onlyIfBetter: boolean;
}

/** One small scored piece of a collected grade, e.g. a quiz. */
export interface CollectedPart {
  id: string;
  title: string;
  /** ISO date the part was written. */
  date: string;
  maxPoints: number;
  /** ISO date of the lesson before; absent = derived from the lesson times (`defaultPreviousLesson`). */
  previousLesson?: string;
  /** Where the scores came from, so a re-import updates this part. */
  artemis?: { host: string; courseId: number; exerciseId: number };
}

/** A course's lessons on one ISO weekday (1 = Monday) and their periods. */
export interface CollectedLessons {
  weekday: number;
  periods: number[];
}

/** A collected grade (Sammelnote, issue #443, docs/dev/collected_grades.md): many parts, absence rules, a grading key from percent. */
export interface CollectedConfig {
  parts: CollectedPart[];
  lessons: CollectedLessons[];
  rules: { quizDay: CollectedAction; lessonBefore: CollectedAction };
}

/** One student's points on one part of a collected grade. */
export interface CollectedCell {
  points?: number;
}

/** Something graded in a course (issue #375): everything but the ids is sealed. Exam items hold only the settings of a linked exam (grades come live from its results); final items hold manual term grades. */
export interface GradeItemRecord extends MaybeUndecryptable {
  id: string;
  courseId: string;
  updatedAt?: string;
  title?: string;
  type?: GradeItemType;
  /** Name of an `other` item type. */
  customType?: string;
  categoryId?: string;
  /** ISO date. */
  date?: string;
  termId?: string;
  scale?: GradeItemScale;
  /** Raw-point items: the maximum and the key from percent to the course scale. */
  maxPoints?: number;
  gradingKey?: GradingKeyConfig;
  /** Weight within its category; absent = 1. */
  weight?: number;
  teams?: GradeTeam[];
  examId?: string;
  /** Exam items: the teacher's pick (exam row pseudonym key) for a course student with several graded rows in the exam (#467). */
  examRowPicks?: Record<string, string>;
  /** Kept in the list but left out of every average. */
  excluded?: boolean;
  /** Set while a course-scale change is still converting this item's grades: they are still on this scale. */
  convertFrom?: CourseScale;
  /** A participation period (issue #389): the item's grades are taken over from the notes in this range. */
  participation?: ParticipationRange;
  /** A criterion sheet's snapshot (issue #387); graded on the sheet use page (`components/sheetUse/GradeTab`). */
  rubric?: GradeItemRubric;
  /** Shared by the items made from one use of a sheet, so they open in one entry screen. */
  rubricGroup?: string;
  /** The plan of a sheet use: every group and every student without one, in order; the same on every item of the use. */
  schedule?: SheetSlot[];
  /** A collected grade (issue #443): graded on its own page (`routes/courses/[id]/collected/[item]`). */
  collected?: CollectedConfig;
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}

/** One student's grade on one item (issue #375); everything but the ids is sealed. */
export interface GradeEntryRecord extends MaybeUndecryptable {
  id: string;
  itemId: string;
  studentId: string;
  updatedAt?: string;
  /** Numeric mark on the item's scale (a grade, 0–15 points or raw points). */
  value?: number;
  /** Symbol of a symbol item. */
  symbol?: string;
  /** Visual tendency of a grade 1–6; never counted. */
  tendency?: GradeTendency;
  note?: string;
  /** Set while the grade is the copy of this team's grade. */
  fromTeam?: string;
  /** The scale a scale change already converted this grade to, so a resumed change never converts it twice. */
  convertedTo?: CourseScale;
  /** Criterion sheet values per row id (issue #387); `value` holds their result unless `override`. */
  criteria?: Record<string, RubricCell>;
  /** The result was typed by hand and is kept when criteria change. */
  override?: boolean;
  /** The participation suggestion this grade was taken over from (issue #389); a typed grade clears it. */
  takenFrom?: number;
  /** Written by an AI agent through the connector (issue #387, `lib/gradebook/agentGrades.ts`): counts nowhere until `confirmedAt`, and stays afterwards so the provenance shows. */
  agent?: GradeEntryAgent;
  /** When an agent token last wrote the row, as the server recorded it; only on rows as stored, opening turns it into an open suggestion (`openedAgentEntry`). */
  agentTokenAt?: string;
  /** Collected grade (issue #443): points per part id. */
  parts?: Record<string, CollectedCell>;
  /** Collected grade: ISO dates the student was absent (only part dates and their previous lessons). */
  absences?: string[];
  /** Collected grade: the computed percentage, kept for display. */
  percent?: number;
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}

/** An AI agent's criterion suggestion on a grade (GDPR Art. 22: the teacher confirms each student). */
export interface GradeEntryAgent {
  /** The agent's short reason, shown beside the suggestion. */
  note: string;
  /** When the agent last wrote it (ISO timestamp). */
  at: string;
  /** When the teacher confirmed it (ISO timestamp); absent while open. */
  confirmedAt?: string;
  /** When the teacher last changed the open suggestion: from then on the agent may no longer write it. */
  editedAt?: string;
}

/** One earlier version of a participation note, kept for the legal log. */
export interface ParticipationNoteVersion {
  /** When this version was replaced (ISO timestamp). */
  at: string;
  date: string;
  symbol?: string;
  value?: number;
  tendency?: GradeTendency;
  comment?: string;
  /** Set when this version was a deleted note that a later edit restored. */
  deletedAt?: string;
}

/** One participation observation of a student in a course (issue #389, docs/dev/participation.md); everything but the ids and server timestamps is sealed. */
export interface ParticipationNoteRecord extends MaybeUndecryptable {
  id: string;
  courseId: string;
  studentId: string;
  /** Server receipt time (all-server only; a move or import resets it, so `recordedAt` is the reference). */
  createdAt?: string;
  updatedAt?: string;
  /** Lesson date (ISO), editable for late entries. Decrypted only. */
  date?: string;
  /** A symbol of the course scheme. */
  symbol?: string;
  /** A direct grade on the course scale. */
  value?: number;
  tendency?: GradeTendency;
  comment?: string;
  /** When the note was first typed (ISO timestamp); never changes. */
  recordedAt?: string;
  /** When the note was last edited. */
  editedAt?: string;
  /** Earlier versions, oldest first. */
  history?: ParticipationNoteVersion[];
  /** Set once the note is deleted; it stays in the log struck through. */
  deletedAt?: string;
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}
