import type { MaybeUndecryptable } from './decryptGuard';
import type { StepChecks } from '#lib/exam/examChecks';
import type { ModuleName } from '#lib/stores/capabilities';
import type { TimeExtension } from '#lib/students/timeExtension';
import type { OmrPageStats, OmrRunInfo } from '#lib/grading/omrSettings';
import type { GradeEntryRecord, GradeItemRecord, GradingScheme, ParticipationNoteRecord } from './schemaGradebook';
import type { OmrBubbleState, OmrShapeFeatures, OmrShapeReason } from '#lib/grading/omrShape';

// The gradebook and OMR-template shapes live in their own files; callers keep importing from here.
export * from './schemaGradebook';
export * from './schemaOmr';

/** How a pseudonym key was derived: 1 = SHA-256 of the raw value (raw in this browser), 2 = keyed per-exam HMAC (issue #177). */
export type PseudonymVersion = 1 | 2;

/** IndexedDB schema types for Dexie. SECURITY: all *_ct fields are Uint8Array ciphertext before IDB write; decrypted only at point of use, never stored decrypted. Encryption at rest is the PRIMARY protection on shared machines; the hygiene.ts wipe is best-effort UX. */

export interface GradeCutoff {
  grade: string;      // e.g. "1", "2", "3", "4", "5", "6"
  label: string;      // e.g. "Sehr gut", "Gut", etc.
  minPercentage: number; // e.g. 90 (90%)
}

export interface GradingKeyConfig {
  preset: 'linear_50' | 'linear_40' | 'even_split' | 'custom';
  cutoffs: GradeCutoff[];
}

/** The writing space's heading and note, and the rest-of-page area (issues #156, #228); the printed text stays German. Extra pages print the heading even when the area is off. */
export interface ExtraNotes {
  title: string;
  /** Printed below the title, smaller; may be empty. */
  description: string;
  minHeightCm: number;
  maxHeightCm: number;
  /** False keeps only the heading for extra pages, without the rest-of-page area; absent = true (every block stored before #228). */
  fill?: boolean;
}

/** Whether the exam ends with the rest-of-page writing area. */
export const fillsLastPage = (notes: ExtraNotes | null | undefined): boolean => !!notes && notes.fill !== false;

/** Compares writing-space settings as stored (`fill` absent means on), so an autosave sees no change where the store only normalised. */
export const extraNotesKey = (notes: ExtraNotes | null | undefined): string =>
  JSON.stringify(notes ? { title: notes.title, description: notes.description ?? '', minHeightCm: notes.minHeightCm, maxHeightCm: notes.maxHeightCm, fill: notes.fill !== false } : null);

/** Exam type of a new exam and the one printed when an exam names none: neutral, not one Land's term (#495); German like all exam output. */
export const DEFAULT_EXAM_TYPE = 'Prüfung';

export const DEFAULT_EXTRA_NOTES: ExtraNotes = {
  title: 'Platz für weitere Lösungen',
  description: 'Zugehörigkeit zu einer Aufgabe bitte deutlich darstellen.',
  minHeightCm: 4,
  maxHeightCm: 12,
};

export type ExamVersionKind = 'group' | 'retake';

/** One printed variant of an exam: an A–D group or a retake N, N2… (issues #339, #348, `lib/exam/versions.ts`); plaintext layout metadata like the exam's. */
export interface ExamVersion {
  /** Client-chosen and kept, like MC group ids. */
  id: string;
  kind: ExamVersionKind;
  /** A–D or N, N2…N9; never relabelled once given. */
  label: string;
  orderIndex: number;
  /** The retake's own date; empty prints the exam's. */
  datum?: string | null;
  /** Ids of the exercises / MC groups that start on a new page in this version. */
  pageBreaks?: string[] | null;
}

export interface ExamRecord extends MaybeUndecryptable {
  id: string;            // UUID
  teacherId: string;
  /** The server rows' pseudonym version (all-server; `mapApiToExamRecord` defaults a missing value to 1). Hybrid rows carry their own. */
  pseudonymVersion?: PseudonymVersion;
  title?: string;
  testart?: string;
  grade?: string;
  klasse?: string;
  /** Printed course (`\Klasse`) when set; empty means grade + klasse (`examCourse`). */
  course?: string;
  /** The teacher's course the exam is written in (issue #374); the printed text stays in `klasse`/`course`. Undefined leaves the stored link alone on a save, null unlinks it. */
  courseId?: string | null;
  datum?: string;
  /** Working time in whole minutes (issue #265); printed with the date through `printedDatum`. */
  durationMinutes?: number | null;
  /** Reading time before the working time, whole minutes; 0 or unset means none (issue #265). Printed through `printedDatum`. */
  readingMinutes?: number | null;
  nr?: string;
  fach?: string;
  /** Optional organising label, never printed on the exam (issue #57). */
  topic?: string;
  lehrernachname?: string;
  infoText?: string;
  latexPreamble?: string;
  latexTemplate?: string;
  gradingKey?: GradingKeyConfig;
  /** The exam's versions in print order; every exam has at least one (`versionsOf`). */
  versions?: ExamVersion[];
  /** Set only by `bindVersion` (`lib/exam/versions.ts`): the version this copy is printed as; never saved. */
  boundVersionId?: string;
  /** Set only by `bindVersion`: the label printed in the title, null with a single version; never saved. */
  versionLabel?: string | null;
  /** Set only by `bindVersion`: the bound version's own date (retakes); never saved. */
  versionDatum?: string | null;
  /** Set only by `bindVersion`: the bound version's page breaks (ids of exercises / MC groups that start on a new page); never saved directly. */
  pageBreaks?: string[] | null;
  /** Prints a handwritten name line next to the QR sticker box (issue #127); layout only. */
  nameLine?: boolean;
  /** Prints the MC correction legend at every MC task (issue #192); layout only. */
  mcCorrectionHint?: boolean;
  /** Multi-sheet layout (issue #220, `lib/exam/printLayout.ts`): a page code on every page; absent/false keeps the pre-#220 layout. */
  pageCodes?: boolean;
  /** 'duplex' (2 pages per sheet) or 'booklet' (4 per folded A3 sheet); only with `pageCodes`. */
  printLayout?: 'duplex' | 'booklet';
  /** Sticker spots in sticker mode: 'cover', 'sheet', 'a3' or 'leaf' (`stickerPagesOf`). */
  stickerSpots?: 'cover' | 'sheet' | 'a3' | 'leaf';
  /** 'stickers' or 'copies' (personalised copies); the compiled sheet's sticker spots follow it. */
  printMode?: 'stickers' | 'copies';
  /** Pattern of writing pages (issue #228): 'empty', 'squared' (5 mm), 'dotted' (5 mm) or 'lined' (8 mm); absent = 'empty'. */
  paperStyle?: 'empty' | 'squared' | 'dotted' | 'lined';
  /** Writing pages after the points table in every copy (issue #228), 0..20. */
  extraPages?: number;
  /** Shift of imposed A3 booklet sheets in mm, positive to the right (issue #228); absent = 0. */
  bookletOffsetMm?: number;
  /** False when the exam is graded outside Examance (issue #228): no corner markers and scan steps greyed out; absent = true. */
  digitalGrading?: boolean;
  /** Without digital grading: page 1 keeps one box for a results QR sticker (DiRueLei); absent = false. */
  resultsQrBox?: boolean;
  /** The tinted cut-off corner on every page (issue #272); absent = as `digitalGrading`. */
  cutCorner?: boolean;
  /** A booklet's fold strip (issue #272); absent = as `digitalGrading`. */
  foldStrip?: boolean;
  /** Squared answer fields print as a 5 mm dot grid (issue #314); absent = false. */
  dottedFields?: boolean;
  /** Base font size of the exam sheets in pt (issue #402); absent = 10. */
  fontSize?: 10 | 11 | 12;
  /** Header fields, writing space texts and the printed titles of groups and exercises are LaTeX (#470); absent = printed as typed. */
  latexTitles?: boolean;
  /** Karo block for extra solutions at the end of the exam (issue #156); null/absent = off; layout only. */
  extraNotes?: ExtraNotes | null;
  /** Ticks the teacher set by hand on the Print and MC steps (issue #212); written only through `examRepository.saveStepChecks`, never with the rest of the record. */
  stepChecks?: StepChecks;
  /** Overview-list flags (issue #252); written only through `examRepository.saveFlags`, never with the rest of the record. */
  isFavorite?: boolean;
  /** ISO time the exam was archived; absent = not archived. */
  archivedAt?: string;
  /** ISO date; absent only on a partial copy (proposal header, old payload), never invented by the mapper. */
  retentionUntil?: string;
  /** Set by the server once retention erased this exam's results; its kept statistics are then never rebuilt (issue #238). */
  resultsPurgedAt?: string;
  /** Shared with every account of the installation (issue #251); written only through `lib/api/examSharing.ts`. */
  isShared?: boolean;
  sharedAt?: string;
  /** The owner answered the share question asked on creation. */
  shareAskedAt?: string;
  /** The shared exam this one was forked from (its direct parent); absent for an original. */
  copiedFromExamId?: string;
  compilationStatus?: 'pending' | 'compiled' | 'failed';
  createdAt?: string;
  isDirty?: boolean;
  /** AES-256-GCM encrypted payload containing title, metadata, & LaTeX templates. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

export interface ExerciseRecord extends MaybeUndecryptable {
  id: string;            // UUID
  teacherId?: string;
  examId?: string;
  orderIndex?: number;
  /** Inside an exam: the version this link belongs to (issues #339, #348). */
  versionId?: string;
  mcGroupId?: string;
  subIndex?: number;
  title?: string;
  name?: string;
  latexBody?: string;
  maxPoints: number;
  topicTag?: string;
  grade?: string;
  subject?: string;
  version?: number;
  exerciseGroupId?: string;
  variantKey?: string;
  isCurrent?: boolean;
  createdAt?: string;
  updatedAt?: string;
  questionType: 'free_text' | 'mc' | 'sc' | 'tf';
  options?: string[];
  correctAnswers?: number[];
  penalty: number;
  /** The title is printed as LaTeX (#470); absent = printed as typed. */
  latexTitle?: boolean;
  /** The exercise's code was withheld: it came from a results-only archive of another teacher. Name, points and answer key are there, so its scans and scores grade and count as usual, but there is no LaTeX to compile or edit. */
  codeWithheld?: boolean;
  /** Shared with every account of the installation (issue #65); own rows only. */
  isShared?: boolean;
  /** The group was copied from another account: it can be proposed back, never shared. */
  groupCopied?: boolean;
  /** The group's library flags (issue #252), saved only through `saveGroupMetadata`. */
  groupFavorite?: boolean;
  groupArchivedAt?: string;
  /** The owner already answered the share question for this group (issue #263). */
  groupShareAsked?: boolean;
  /** AES-256-GCM encrypted payload containing title, name, latexBody, options, correctAnswers. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

/** A file attached to an exercise so its LaTeX can reference it by name (`\includegraphics{figure.png}`). Bytes are AES-256-GCM encrypted (`dataCt`/`dataIv`) like a scan; `data` holds plaintext only when no session key exists. `filename`, `mimeType`, `byteSize` stay clear (Dexie index/display fields). */
export interface ExerciseResourceRecord {
  id: string;            // UUID
  exerciseId: string;
  /** Sanitized, flat name referenced from the LaTeX source. Unique per exercise. */
  filename: string;
  mimeType: string;
  byteSize: number;
  createdAt?: string;
  /** AES-256-GCM ciphertext of the raw file bytes. */
  dataCt?: Uint8Array;
  /** 12-byte GCM IV for dataCt. */
  dataIv?: Uint8Array;
  /** Raw bytes — only set when the record was written without a session key. */
  data?: Uint8Array;
  /** Local bytes exist that the server has not been given yet. */
  pendingUpload?: boolean;
  /** Row id on the server, when this file has been uploaded. */
  remoteId?: string;
  /** Exercise the server files this resource under (differs while staging). */
  remoteExerciseId?: string;
}

export interface ExamExerciseRecord {
  examId: string;
  /** The exam version this link belongs to (issues #339, #348); part of the key, so one exercise may sit in several versions. */
  versionId: string;
  exerciseId: string;
  orderIndex: number;
  /** UUID shared by all sub-exercises grouped into one MC Aufgabe block. */
  mcGroupId?: string;
  /** 1-based position within the MC group (a, b, c...). */
  subIndex?: number;
}

export interface ExamMcGroupRecord {
  id: string;          // groupId (UUID)
  examId: string;
  versionId: string;
  title: string;       // e.g. "Grundlagen"
  scoringText: string; // e.g. "Für jedes korrekte Kreuz 1BE; für jedes falsche -0,5BE. ..."
  orderIndex: number;  // position of this MC block in the exam
}

/** Provenance/confidence of an OMR-derived MC score, set by omrWorker.ts / cleared on manual edit. */
export interface OmrScoreMeta {
  confidence: 'high' | 'ambiguous' | 'failed';
  /** `agent`: a point suggestion of an AI agent through the MCP bridge (issue #361); it counts like an unchecked reading until confirmed, and keeps `agent` afterwards so the provenance stays visible. */
  source: 'omr' | 'manual' | 'agent';
  /** The agent's reason for its suggestion, shown beside it. */
  agentNote?: string;
  /** True when fiducial registration was uncertain (e.g. affine fallback or high residual / non-orthogonal). */
  alignmentUncertain?: boolean;
  /** True when the page was read with a template whose boxes mostly missed the printed ones (`fitUncertain`): the layout may not be the printed one. */
  templateMismatch?: boolean;
  /** Option indices the worker flagged as uncertain (light mark, partial erase, multi-mark on sc/tf). */
  flaggedOptions?: number[];
  /** Snapshot of initial detection before user verification or correction. */
  original?: {
    confidence: 'high' | 'ambiguous' | 'failed';
    selectedOptions: number[];
    score?: number;
    flaggedOptions?: number[];
  };
  /** ISO timestamp when the detection was verified or corrected; for an agent row with parts, set once every part is confirmed. */
  reviewedAt?: string;
  /** Agent rows with parts: when each part (letter or `REST_KEY`) was confirmed on its own. */
  partsReviewedAt?: Record<string, string>;
  /** Agent rows: when the teacher set the points of an open suggestion or confirmed them before the agent's last write (the whole row, single parts). The app still asks for confirmation; AI tools never change these points (`isHeldFromAgent`). */
  earlierReview?: { row?: string; parts?: Record<string, string> };
    /** Detection batch that produced this row (when, params, algorithm version). Absent on rows detected before settings existed ("not recorded", don't assume current defaults). Carried through review actions (mcScore.ts spreads `omrMeta`) so a verified row keeps its detection provenance. */
  run?: OmrRunInfo;
  /** Registration diagnostics of the page this exercise sits on. */
  pageStats?: OmrPageStats;
    /** Opt-in training-data donation of this verified question: when, the verified selection donated (re-donated only if it changes), and one random token per box (optionIndex -> UUID) reused by every donation of that box so the server replaces the earlier sample. `at`/`label` absent until a donation succeeded. */
  donation?: { at?: string; label?: string; tokens?: Record<number, string> };
    /** Detected bubble boxes drawn over the scan, for every option (blank ones too, to place "missing" annotations). `rect`, `detectedState` and ratios record what the scanner saw and are never rewritten; `state` is the current display state and follows teacher corrections. */
  detections?: {
    /** 0-based, matches OmrPageTemplate.pageIndex. */
    pageIndex: number;
    bubbles: {
      optionIndex: number;
      state: OmrBubbleState;
      /** Normalized [minX, minY, maxX, maxY] in [0,1] of the scan page's (width, height). */
      rect: [number, number, number, number];
      /** The worker's own reading — immutable, unlike `state`. */
      detectedState?: OmrBubbleState;
      /** Dark-pixel fraction inside the box (rounded to 3 decimals). */
      fillRatio?: number;
      /** Redo-zone fill ratio, only for boxes that have a redo zone. */
      redoRatio?: number;
      /** Shape/context measurements (algorithm v2, rounded) — calibration features. */
      shape?: OmrShapeFeatures;
      /** Why shape analysis changed or flagged the reading (immutable, like `detectedState`). */
      reasons?: OmrShapeReason[];
      /** Detector's provisional (closer) reading of an ambiguous box — true = counted as ticked until verified. Immutable; the teacher's decision lives in `selectedOptions`. */
      provisional?: boolean;
      /** Verdict of the algorithm that did not decide (shadow run, `params.algorithm`), kept to compare algorithms on verified data. Immutable. */
      alt?: { algorithm: number; state: OmrBubbleState; reasons?: OmrShapeReason[]; provisional?: boolean };
    }[];
  };
}

export interface ExerciseScoreRecord extends MaybeUndecryptable {
  id: string;               // UUID
  submissionId: string;
  exerciseId: string;
  /** When an agent token last wrote the row, as the server recorded it; only on rows as stored, opening turns it into an open suggestion (`openedAgentScore`). */
  agentTokenAt?: string;
  score?: number;
  selectedOptions?: number[];
  omrMeta?: OmrScoreMeta;
  /** Scores per part letter (Teilaufgabe, issue #187); when present, `score` is the sum of its non-null values. */
  partScores?: Record<string, number | null>;
  /** AES-256-GCM encrypted payload containing score, selectedOptions, omrMeta and partScores. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

/** One objection and reply item of a grading review (issue #226); `key` is an exercise id or `${exerciseId}#${part}`. */
export interface GradingReviewItem {
  key: string;
  label: string;
  objection: string;
  reply: string;
  pointsBefore: number | null;
  pointsAfter: number | null;
}

/** Why a reply's mail counts as unsent: the daily quota, no answer from the server (it may have gone out), or any other reason. */
export type ReplyMailFailure = 'quota' | 'unclear' | 'error';

/** The objection thread of one submission, kept after the result link is gone; one per submission, sealed as one payload. */
export interface GradingReviewRecord extends MaybeUndecryptable {
  id: string;
  submissionId: string;
  items: GradingReviewItem[];
  submittedAt: string | null;
  repliedAt: string | null;
  /** Reply texts held until every objected item is answered (the objection pass, issue #236); cleared when the reply is sent. */
  drafts?: Record<string, string>;
  /** Set while the last reply's mail is unsent, so it can be sent again after a reload; a new reply clears it. */
  mailFailed?: ReplyMailFailure;
  /** AES-256-GCM encrypted payload containing items, submittedAt, repliedAt, drafts and mailFailed. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

/** A pupil's identity within one exam. `fallbackCode`, `studentName`, `studentNumber` exist only on records returned by `decryptStudent()`; stored, they live solely inside `payloadCt`. Writing them back as plain columns is the L17 leak (docs/legal_audit_dsgvo.md) that broke Core Invariant 1. */
export interface StudentRecord extends MaybeUndecryptable {
  examId: string;
  /** The row's pseudonym key, the same value the server stores. Version 2 is the keyed per-exam HMAC (`crypto/pseudonymKey.ts`, issue #177); version 1 is what older builds stored: the raw QR value in this browser, its SHA-256 on the server. Compare rows only through `joinKey()`. */
  pseudonymHmac: string;
  /** 1 or 2; missing means 1. */
  pseudonymVersion?: PseudonymVersion;
  /** The raw value read from the QR code or typed in, when known. Decrypted only (sealed in `payloadCt`), never a plain column. */
  pseudonymRaw?: string;
  /** SHA-256 of the raw value (the version-1 form), kept so an archive can re-key into another account. Decrypted only. */
  pseudonymBase?: string;
  /** Human-readable fallback code (e.g. "A-X7K2M9") for unreadable QR codes. Decrypted only. */
  fallbackCode?: string;
  /** Student full name (e.g. "Erika Mustermann"). Decrypted only. */
  studentName?: string;
  /** Student ID number (e.g. "123456"). Decrypted only. */
  studentNumber?: string;
  /** E-mail address for sending a result link (issue #209). Decrypted only. */
  email?: string;
  /** Mebis participant id, from a Mebis class list (issue #209). Decrypted only. */
  mebisId?: string;
  /** Artemis user id, from an Artemis course. Decrypted only. */
  artemisId?: string;
  /** Entered on the Students page (class list), not created by a scan: deleting a scan keeps the student. Decrypted only. */
  fromList?: boolean;
  /** Number in the class list (issue #266), printed before the name on stickers and exam copies; missing on lists never ordered (`numberStudents` falls back to the name order). Decrypted only. */
  classPosition?: number;
  /** Extra working time (issue #265, `lib/students/timeExtension.ts`). Decrypted only. */
  timeExtension?: TimeExtension;
  /** Gets the exam enlarged to A3, in a separate print file (issue #265). Decrypted only. */
  largePrint?: boolean;
  /** The exam version this student is planned to write (issues #339, #348); the scanned page codes decide in the end. Decrypted only. */
  versionId?: string;
  /** The persistent student this row was taken over from (issue #374, `lib/courses/examSync.ts`). Decrypted only. */
  rosterStudentId?: string;
  /** Course fields changed for this exam only; a course sync keeps them (issue #374, `lib/courses/examOverrides.ts`). Decrypted only. */
  examOverrides?: string[];
  /** AES-256-GCM ciphertext of PII (name, student number, etc.). */
  piiCt: Uint8Array;
  /** 12-byte GCM IV for piiCt. */
  piiIv: Uint8Array;
  /** AES-256-GCM encrypted payload containing fallbackCode, studentName, studentNumber. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

/** A teacher's course (issue #374, docs/dev/courses.md). `title` and `archivedAt` live on the server in plain; the details are sealed and follow the results mode (server in all-server, `db.courseDetails` in hybrid). */
export interface CourseRecord extends MaybeUndecryptable {
  id: string;
  title: string;
  archivedAt?: string | null;
  createdAt?: string;
  /** Subject taught in the course. Decrypted only. */
  subject?: string;
  /** School year, e.g. "2026/27" (`lib/courses/rollover.ts`). Decrypted only. */
  schoolYear?: string;
  /** Grade (Jahrgangsstufe). Decrypted only. */
  grade?: string;
  notes?: string;
  /** The course this one was rolled over from. Decrypted only. */
  predecessorId?: string;
  /** Grading structure of the gradebook (issue #375); absent until the teacher picks one. Decrypted only. */
  gradingScheme?: GradingScheme;
  /** Seating plans of the course (issue #389, `lib/participation/seating.ts`). Decrypted only. */
  seatingPlans?: SeatingPlan[];
  activeSeatingPlanId?: string;
  /** Names shown on a seat instead of the student's name, by student id, for every plan of the course (nicknames, twins). Decrypted only. */
  seatNames?: Record<string, string>;
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}

/** A seating plan (issue #389): a grid whose toggled cells ("col,row") are one-seat tables; touching cells form one table. */
export interface SeatingPlan {
  id: string;
  name: string;
  /** The room (`GET /rooms`) whose tables the plan uses; cols, rows, front and cells are its last known copy. */
  roomId?: string;
  cols: number;
  rows: number;
  /** Where the board is. */
  front: 'top' | 'bottom';
  cells: string[];
  /** Student id per cell; a student may sit at two cells. */
  seats: Record<string, string>;
  /** Seats for one day only; ignored on any other day and dropped at the next save. */
  dayChange?: { date: string; seats: Record<string, string> };
}

/** A pupil across exams, courses and years (issue #374). Everything but the id is sealed; the time extension and large print are disadvantage compensation and never leave the payload. */
export interface RosterStudentRecord extends MaybeUndecryptable {
  id: string;
  updatedAt?: string;
  studentName?: string;
  studentNumber?: string;
  email?: string;
  mebisId?: string;
  artemisId?: string;
  /** Artemis login (user name), for team files (issue #387); never compared with `artemisId`. */
  artemisLogin?: string;
  /** The sticker payload minted once (`formatStudentQr`), so every exam prints the same sticker and personal key, even after a rename. */
  stickerRaw?: string;
  timeExtension?: TimeExtension;
  largePrint?: boolean;
  notes?: string;
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}

/** A student's membership in a course (issue #374); everything but the ids is sealed. */
export interface EnrolmentRecord extends MaybeUndecryptable {
  id: string;
  courseId: string;
  studentId: string;
  updatedAt?: string;
  /** Number in the course list. Decrypted only. */
  classPosition?: number;
  /** ISO date the student joined. Decrypted only. */
  joinedOn?: string;
  /** ISO date the student left the course (drop-out, change of school); a left student is skipped by new exams and syncs. Decrypted only. */
  leftOn?: string;
  leftNote?: string;
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}

export interface SubmissionRecord extends MaybeUndecryptable {
  id: string;            // UUID
  examId: string;
  /** The student's pseudonym key, as on `StudentRecord.pseudonymHmac`; compare through `joinKey()`. */
  pseudonymHmac: string;
  /** 1 or 2; missing means 1. */
  pseudonymVersion?: PseudonymVersion;
  totalScore?: number;
  /** The exam version the scanned page codes named (issues #339, #348); missing means the first version. */
  versionId?: string;
  /** Pages tilted by `TILT_NOTICE_DEG` or more, for the scan list's marker (docs/dev/omr.md "Tilted pages"): null = not measured, 0 = none or reviewed; written only through `submissionRepository.save`'s `tilt` option. */
  tiltedPages?: number | null;
  /** AES-256-GCM ciphertext of scan PDF bytes (native PDF with preserved page structure). */
  scanCt?: Uint8Array;
  /** AES-256-GCM IV for scanCt. */
  scanIv?: Uint8Array;
  /** AES-256-GCM ciphertext of annotation JSON vector layer. */
  annotationCt?: Uint8Array;
  annotationIv?: Uint8Array;
  /** When an agent token last wrote the annotation layer, as the server recorded it; gone once this app saves the layer. */
  annotationAgentAt?: string;
  createdAt: string;
  /** Presence flags, set in both modes even when a list read left `scanCt`/`annotationCt` out (`submissionRepository.getByExamId` options); hybrid keeps them on the `submissions` row (issue #414). */
  hasScan?: boolean;
  hasAnnotations?: boolean;
  /** AES-256-GCM encrypted payload containing totalScore. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

/** A hybrid submission's sealed scan and annotation layer, apart from its row so list reads never load them (issue #414); keyed by the submission id, bytes as sealed (`sealScan`/`sealAnnotation`). */
export type SubmissionBlobRecord = Pick<SubmissionRecord, 'id' | 'scanCt' | 'scanIv' | 'annotationCt' | 'annotationIv'>;

export interface AuditEntry extends MaybeUndecryptable {
  id: string;            // UUID
  action: 'LOGIN' | 'EXPORT' | 'DELETE' | 'VIEW' | 'EXTEND_RETENTION';
  targetId?: string;
  timestamp: string;     // ISO datetime
  note?: string;
  /** AES-256-GCM encrypted payload containing note. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}

/** Who a workspace belongs to; see `lib/db/workspace.ts`. */
export interface WorkspaceOwner {
  /** `'local-vault'` only on manifests from before local mode was discontinued (legacy detection). */
  kind: 'local-vault' | 'account';
  /** Teacher id (or e-mail for sessions restored without one). */
  accountId: string | null;
  /** Normalised backend origin the account lives on. */
  backendOrigin: string | null;
  /** The account's e-mail, only so a blocked screen can say whose workspace this is. */
  accountEmail?: string | null;
}

/** The single row of the `workspace` table: whose key sealed this database's data and the account's last storage mode here (offline loads only; the real mode lives on the server, `GET /user/capabilities`). `'all-local'` marks a workspace from before local mode was discontinued. */
export interface WorkspaceManifestRecord {
  /** Always `'current'` (single-row table). */
  id: 'current';
  /** Random id, new for every reset; offline-queue entries are bound to it. */
  workspaceId: string;
  /** Null until the account has chosen a mode. */
  mode: 'all-server' | 'hybrid' | 'all-local' | null;
  /** Null until the first unlock claims the workspace. */
  owner: WorkspaceOwner | null;
  /** A known constant sealed under the owner's data key: proves a session key belongs to this workspace. */
  canaryCt: Uint8Array | null;
  canaryIv: Uint8Array | null;
  /** Legacy field from the per-browser mode era; ignored. */
  explicit?: boolean;
  createdAt: string;
}

/** A server write waiting for the connection (`services/offlineQueue.ts`); kept out of `vaultTables()`. */
/** Why the server did not take a write: the account stores no results there, an admin blocked an app module, or another refusal of a write sent again; `erasure`: a student was erased after this change to seats or teams was made. */
export type HeldReason = { kind: 'storage' } | { kind: 'module'; module: ModuleName } | { kind: 'erasure' } | { kind: 'refused'; message: string };

export interface QueuedRequest {
  id: string;
  url: string;
  /** PUT serves the per-exercise score endpoint, keyed by (submission, exercise): idempotent, hence safe to replay from the queue. */
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Extra request headers replayed with the write, e.g. the trash group (`X-Trash-Group`) of a delete. */
  headers?: Record<string, string>;
  /** Strictly increasing per tab: the replay order. */
  timestamp: number;
  /** The workspace (`lib/db/workspace.ts`) whose data this write belongs to. Replayed only into that workspace: after a mode switch or under another account the write is meaningless or harmful. Missing on entries from before the manifest; `stampUnboundQueueEntries` adopts those once. */
  workspaceId?: string;
  /** Refused as saved elsewhere meanwhile (#465): stays stored, holding back everything queued behind it, until the teacher chooses keep mine or take theirs. */
  awaitingDecision?: true;
  /** The server takes no results of this account: stays stored without holding back later writes, until the teacher sends or discards it (`HeldWritesBanner.svelte`). */
  held?: true;
  /** In memory only: the body is sealed and not opened (the tab is locked), so the entry is never sent. */
  closed?: true;
  /** In memory only: closed because this account's key does not open it; stays stored until the teacher discards it. */
  unreadable?: true;
  /** The row a POST creates, for readers while the body is closed (`createdRow`). */
  rowId?: string;
  /** A held write the teacher sent again: any refusal holds it again, so it is never dropped without an answer. */
  released?: true;
  /** The teacher sends seats or teams although a student was erased since: the waiting time is left out. */
  erasureSeen?: true;
  /** Why it is held; missing on a write that only waits behind another held one. */
  heldReason?: HeldReason;
}

/** A queued write at rest (`services/queueStore.ts`): its body is sealed with the AAD `queue:v1:<id>`; without `ct` it has none. */
export interface SealedQueueRow extends Omit<QueuedRequest, 'body' | 'closed' | 'unreadable'> {
  ct?: Uint8Array;
  iv?: Uint8Array;
}

/** A delete held in this browser's trash (hybrid results, issue #125; `lib/trash/localTrash.ts`). Rows are kept exactly as stored, still sealed under their row-bound AAD, so a restore re-inserts them without re-encrypting. */
export interface LocalTrashRecord {
  id: string;
  /** One UI action; shared with the server trash entries of the same action. */
  groupId: string;
  kind: 'exam' | 'student' | 'submission' | 'scores' | 'grading' | 'annotations' | 'exercise' | 'course' | 'roster_student' | 'enrolment' | 'grade_item' | 'grade_entry' | 'participation_note';
  /** Missing on course, roster and gradebook entries (issues #374, #375), which belong to no exam. */
  examId?: string;
  /** Plain course title of a course entry, for the Trash page. */
  courseTitle?: string;
  /** Plain exercise name of an `exercise` entry (its scores; the exercise itself is in the server trash). */
  exerciseName?: string;
  /** Plain index values the stored rows already carry (never a name). */
  pseudonymHmac?: string;
  submissionId?: string;
  deletedAt: string;
  purgeAfter: string;
  rows: {
    examStudents?: StudentRecord[];
    submissions?: SubmissionRecord[];
    exerciseScores?: ExerciseScoreRecord[];
    gradingReviews?: GradingReviewRecord[];
    courseDetails?: CourseRecord[];
    rosterStudents?: RosterStudentRecord[];
    courseEnrolments?: EnrolmentRecord[];
    gradeItems?: GradeItemRecord[];
    gradeEntries?: GradeEntryRecord[];
    participationNotes?: ParticipationNoteRecord[];
  };
  /** Submissions as they were before an in-place clear (grading); put back only while still cleared. */
  cleared?: SubmissionRecord[];
}

/** A compiled PDF kept across reloads (issue #341, `lib/latex/compileStore.ts`): everything but the slot key and its LRU stamps is sealed, the content hash included, so no plaintext hash of exam content is stored. */
export interface CompiledPdfRecord {
  /** `kind:id:variant` (`makeSlotKey`). */
  slotKey: string;
  lastAccess: number;
  sizeBytes: number;
  /** AES-256-GCM of the sealed payload (meta JSON, PDF and aux files), bound to the slot key. */
  ct: Uint8Array;
  iv: Uint8Array;
}
