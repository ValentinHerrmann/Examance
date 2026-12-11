/** Pure: which title, header and layout fields of two exams differ (exam proposals, issue #251); plain fields carry both values, grouped ones only their label. */
import type { ExamRecord } from '#lib/db/schema';
import type { TranslationKey } from '#lib/i18n';

export interface ExamHeaderChange {
  labelKey: TranslationKey;
  /** Shown values (plain fields only). */
  from?: string;
  to?: string;
}

const PLAIN: [keyof ExamRecord, TranslationKey][] = [
  ['title', 'exam.metadataEditor.examTitle'],
  ['testart', 'exam.metadataEditor.testart'],
  ['nr', 'exam.metadataEditor.nr'],
  ['fach', 'exam.metadataEditor.fach'],
  ['grade', 'exam.metadataEditor.grade'],
  ['klasse', 'exam.metadataEditor.klasse'],
  ['course', 'exam.metadataEditor.course'],
  ['datum', 'exam.metadataEditor.datum'],
  ['durationMinutes', 'exam.metadataEditor.dauer'],
  ['readingMinutes', 'exam.metadataEditor.reading'],
  ['topic', 'exam.metadataEditor.topic'],
  ['lehrernachname', 'exam.metadataEditor.lehrernachname'],
  ['infoText', 'exam.metadataEditor.infoText'],
];

const GROUPED: [(keyof ExamRecord)[], TranslationKey][] = [
  [['gradingKey'], 'examSharing.proposals.fieldGradingKey'],
  [['extraNotes'], 'examSharing.proposals.fieldExtraNotes'],
  [
    ['nameLine', 'mcCorrectionHint', 'pageCodes', 'printLayout', 'stickerSpots', 'printMode', 'paperStyle', 'extraPages', 'bookletOffsetMm', 'digitalGrading', 'resultsQrBox', 'cutCorner', 'foldStrip', 'dottedFields', 'fontSize'],
    'examSharing.proposals.fieldPrint',
  ],
];

const shown = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The fields `to` changes against `from`, in form order. */
export function examHeaderChanges(from: ExamRecord, to: ExamRecord): ExamHeaderChange[] {
  const out: ExamHeaderChange[] = [];
  for (const [field, labelKey] of PLAIN) {
    if (shown(from[field]) !== shown(to[field])) out.push({ labelKey, from: shown(from[field]), to: shown(to[field]) });
  }
  for (const [fields, labelKey] of GROUPED) {
    if (fields.some((f) => !same(from[f], to[f]))) out.push({ labelKey });
  }
  return out;
}
