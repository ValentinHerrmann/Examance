/** One MC option bubble's location on a compiled exam page, in PDF points (72/in). */
export interface OmrBubbleRect {
  exerciseId: string;
  optionIndex: number;
  /** PDF user-space rect [x0, y0, x1, y1], origin bottom-left of the page. */
  rect: [number, number, number, number];
  /** Redo-zone rect immediately left of the box (PDF points), present only on exams compiled after undo/redo support was added. Absent → worker uses legacy 2-band logic. */
  redoRect?: [number, number, number, number];
}

/** One corner fiducial marker's location on a compiled exam page, in PDF points. */
export interface OmrFiducialRect {
  /** 0=bottom-left, 1=bottom-right, 2=top-right, 3=top-left. */
  corner: 0 | 1 | 2 | 3;
  rect: [number, number, number, number];
}

/** Which printed score box: an exercise's box, a part's box, a column of the bottom table, its Σ or its grade cell. */
export type OmrScoreBoxKind = 'task' | 'part' | 'cell' | 'sum' | 'grade';

/** One printed score box's blank area (issue #187), in PDF points like OmrBubbleRect. */
export interface OmrScoreBoxRect {
  box: OmrScoreBoxKind;
  /** Exam position (`\thePunkte`, 1-based) for task, part and cell boxes. */
  position?: number;
  /** Part letter for part boxes. */
  part?: string;
  rect: [number, number, number, number];
}

/** Where a student writes (issue #361): a gap line, a lined field or a box (squared, dot grid, blank space), in PDF points. */
export interface OmrAnswerField {
  type: 'gap' | 'line' | 'box';
  /** Absent for a field outside any exercise. */
  exerciseId?: string;
  rect: [number, number, number, number];
}

/** One printed line of the blank sheet (issue #361): exercise text, or a code listing in a monospaced font, in PDF points. */
export interface OmrPrintedLine {
  kind: 'text' | 'code';
  rect: [number, number, number, number];
}

export interface OmrPageTemplate {
  pageIndex: number;
  pageWidthPt: number;
  pageHeightPt: number;
  fiducials: OmrFiducialRect[];
  bubbles: OmrBubbleRect[];
  /** Absent on templates captured before version 2. */
  scoreBoxes?: OmrScoreBoxRect[];
  /** Absent on templates captured before answer fields were recorded (issue #361). */
  answerFields?: OmrAnswerField[];
  /** Absent on templates captured before printed text was recorded (issue #361). */
  printed?: OmrPrintedLine[];
}

export interface OmrTemplatePayload {
  pages: OmrPageTemplate[];
  /** Capture format; 2 adds score boxes and `positions`. Absent = 1. */
  version?: number;
  /** Exam position -> the exercise ids its score box sums (one, or an MC group's members). Empty when the capture could not map positions safely. */
  positions?: Record<number, string[]>;
  /** The page-code label of the exam version this layout prints (`pageCodeLabel`); absent for version A and older captures. */
  versionLabel?: string;
}

export interface OmrTemplateRecord {
  /** `omrTemplateKey(examId, versionId)`: the exam id for the first version, so older templates stay valid. */
  id: string;
  examId: string;
  /** Hash of the ordered (exerciseId, questionType, options.length, correctAnswers, penalty) tuples this template was built from — used to detect a stale template after an answer-key edit. Never silently regenerated; the UI gates on a mismatch. */
  exercisesHash: string;
  createdAt: string;
  /** AES-256-GCM encrypted payload containing { pages: OmrPageTemplate[] }. */
  payloadCt?: Uint8Array;
  /** 12-byte GCM IV for payloadCt. */
  payloadIv?: Uint8Array;
}
