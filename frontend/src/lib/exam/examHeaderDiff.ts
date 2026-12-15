/** Pure: every content field an exam proposal or update can take (issue #251), by the server's snake_case name, with its label and how its value reads. */
import type { ExamRecord } from '#lib/db/schema';
import type { TranslationKey } from '#lib/i18n';
import { gradingKeyRows } from '#lib/analytics/gradingKey';

type Format = 'text' | 'number' | 'bool' | 'enum' | 'gradingKey' | 'extraNotes' | 'logo';

export interface ExamFieldDef {
  /** The server's field name (`EXAM_CONTENT_FIELDS` and the pseudo-field `logo`). */
  name: string;
  /** The record field; null for the logo, which is no record field. */
  key: keyof ExamRecord | null;
  labelKey: TranslationKey;
  format: Format;
  /** Enum values: the option labels. */
  options?: Record<string, TranslationKey>;
  /** Appended to a number (`mm`). */
  unit?: string;
}

const meta = (name: string, key: keyof ExamRecord, label: string, format: Format = 'text'): ExamFieldDef => ({ name, key, labelKey: `exam.metadataEditor.${label}` as TranslationKey, format });
const own = (name: string, key: keyof ExamRecord | null, format: Format, extra: Partial<ExamFieldDef> = {}): ExamFieldDef => ({ name, key, labelKey: `examSharing.fields.${key ?? name}` as TranslationKey, format, ...extra });

/** In form order: header, then layout and print settings, each on its own row. */
export const EXAM_FIELDS: readonly ExamFieldDef[] = [
  meta('title', 'title', 'examTitle'),
  meta('testart', 'testart', 'testart'),
  meta('nr', 'nr', 'nr'),
  meta('fach', 'fach', 'fach'),
  meta('grade', 'grade', 'grade'),
  meta('klasse', 'klasse', 'klasse'),
  // Not `exam.metadataEditor.course`: that is the editor's short "printed" tag, not a field name.
  own('course', 'course', 'text'),
  meta('datum', 'datum', 'datum'),
  meta('duration_minutes', 'durationMinutes', 'dauer', 'number'),
  meta('reading_minutes', 'readingMinutes', 'reading', 'number'),
  meta('topic', 'topic', 'topic'),
  meta('lehrernachname', 'lehrernachname', 'lehrernachname'),
  meta('info_text', 'infoText', 'infoText'),
  own('grading_key', 'gradingKey', 'gradingKey'),
  own('logo', null, 'logo'),
  own('latex_template', 'latexTemplate', 'text'),
  own('name_line', 'nameLine', 'bool'),
  own('mc_correction_hint', 'mcCorrectionHint', 'bool'),
  own('page_codes', 'pageCodes', 'bool'),
  own('print_mode', 'printMode', 'enum', { options: { stickers: 'exam.print.modeStickers', copies: 'exam.print.modeCopies' } }),
  own('print_layout', 'printLayout', 'enum', { options: { duplex: 'exam.print.duplex', booklet: 'exam.print.booklet.label' } }),
  own('sticker_spots', 'stickerSpots', 'enum', { options: { cover: 'exam.print.spots.cover', sheet: 'exam.print.spots.sheet', a3: 'exam.print.spots.a3', leaf: 'exam.print.spots.leaf' } }),
  own('booklet_offset_mm', 'bookletOffsetMm', 'number', { unit: 'mm' }),
  own('paper_style', 'paperStyle', 'enum', { options: { empty: 'exam.layout.paper.empty', squared: 'exam.layout.paper.squared', dotted: 'exam.layout.paper.dotted', lined: 'exam.layout.paper.lined' } }),
  own('extra_pages', 'extraPages', 'number'),
  own('digital_grading', 'digitalGrading', 'bool'),
  own('results_qr_box', 'resultsQrBox', 'bool'),
  own('cut_corner', 'cutCorner', 'bool'),
  own('fold_strip', 'foldStrip', 'bool'),
  own('dotted_fields', 'dottedFields', 'bool'),
  own('font_size', 'fontSize', 'number', { unit: 'pt' }),
  own('latex_titles', 'latexTitles', 'bool'),
  own('extra_notes', 'extraNotes', 'extraNotes'),
];

/** Class, course, teacher name and date: they differ between parallel courses, so their ticks start off (owner decision, issue #251). */
export const COURSE_FIELDS: readonly string[] = ['klasse', 'course', 'lehrernachname', 'datum'];

const BY_NAME = new Map(EXAM_FIELDS.map((f) => [f.name, f]));

export function examFieldDef(name: string): ExamFieldDef | undefined {
  return BY_NAME.get(name);
}

/** The known fields of `names` in form order; unknown names are dropped. */
export function orderedFields(names: readonly string[]): ExamFieldDef[] {
  const wanted = new Set(names);
  return EXAM_FIELDS.filter((f) => wanted.has(f.name));
}

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** A stored value as text: primitives as they are, structured values as JSON. */
function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** A field's value as the table shows it; "–" when empty. The logo is shown as an image, not text. */
export function formatExamField(def: ExamFieldDef, exam: ExamRecord | null, tr: Translate): string {
  if (!exam || !def.key) return '–';
  const value = exam[def.key] as unknown;
  if (def.format === 'bool') return tr(value ? 'examSharing.fields.on' : 'examSharing.fields.off');
  if (value === null || value === undefined || value === '') return '–';
  switch (def.format) {
    case 'enum':
      return def.options?.[text(value)] ? tr(def.options[text(value)]) : text(value);
    case 'number':
      return def.unit ? `${text(value)} ${def.unit}` : text(value);
    case 'gradingKey':
      return gradingKeyRows(exam.gradingKey, null).map((r) => `${r.grade}: ≥ ${r.minPercent} %`).join(', ');
    case 'extraNotes': {
      const n = exam.extraNotes;
      return n ? `${n.title || '–'} (${n.minHeightCm}–${n.maxHeightCm} cm)` : '–';
    }
    default:
      return text(value);
  }
}
