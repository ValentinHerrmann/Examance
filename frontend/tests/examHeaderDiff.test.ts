import { describe, expect, it } from 'vitest';
import { de } from '../src/lib/i18n/de';
import { COURSE_FIELDS, EXAM_FIELDS, examFieldDef, formatExamField, orderedFields } from '../src/lib/exam/examHeaderDiff';
import { mapApiToExamRecord } from '../src/lib/exam/examMapping';

// Mirror of backend `exam_sharing.EXAM_CONTENT_FIELDS` (title, `exam_copy.EXAM_HEADER_FIELDS`, extra_notes) plus the pseudo-field `logo`.
const SERVER_FIELDS = [
  'title', 'latex_template', 'testart', 'grade', 'klasse', 'course', 'datum', 'duration_minutes', 'reading_minutes', 'nr', 'fach', 'topic',
  'lehrernachname', 'info_text', 'grading_key', 'name_line', 'mc_correction_hint', 'page_codes', 'print_layout', 'sticker_spots', 'print_mode',
  'paper_style', 'extra_pages', 'booklet_offset_mm', 'digital_grading', 'results_qr_box', 'cut_corner', 'fold_strip', 'dotted_fields', 'font_size',
  'latex_titles', 'extra_notes', 'logo',
];

/** The catalog string at a dotted key, or undefined. */
function lookup(key: string): unknown {
  return key.split('.').reduce<any>((node, part) => node?.[part], de);
}

describe('examHeaderDiff (issue #251)', () => {
  it('covers every content field of the server, and nothing else', () => {
    const byName = (a: string, b: string) => a.localeCompare(b);
    expect(EXAM_FIELDS.map((f) => f.name).sort(byName)).toEqual([...SERVER_FIELDS].sort(byName));
  });

  it('labels every field and option with an existing German string', () => {
    for (const f of EXAM_FIELDS) {
      expect(typeof lookup(f.labelKey), f.name).toBe('string');
      for (const key of Object.values(f.options ?? {})) expect(typeof lookup(key), `${f.name} option`).toBe('string');
    }
  });

  it('labels the course with its own field name, not the editor\'s "printed" tag (regression)', () => {
    const course = examFieldDef('course')!;
    expect(course.labelKey).not.toBe('exam.metadataEditor.course');
    expect(lookup(course.labelKey)).not.toBe(de.exam.metadataEditor.course);
  });

  it('starts class, course, teacher name and date unticked', () => {
    expect([...COURSE_FIELDS].sort((a, b) => a.localeCompare(b))).toEqual(['course', 'datum', 'klasse', 'lehrernachname']);
  });

  it('reads each record field from the mapped server payload', () => {
    const exam = mapApiToExamRecord({ id: 'e', title: 'T', course: 'Q11 Inf', print_layout: 'booklet', font_size: 12, name_line: true });
    const tr = (key: string) => String(lookup(key));
    expect(formatExamField(examFieldDef('course')!, exam, tr as any)).toBe('Q11 Inf');
    expect(formatExamField(examFieldDef('print_layout')!, exam, tr as any)).toBe(de.exam.print.booklet.label);
    expect(formatExamField(examFieldDef('font_size')!, exam, tr as any)).toBe('12 pt');
    expect(formatExamField(examFieldDef('name_line')!, exam, tr as any)).toBe(de.examSharing.fields.on);
    expect(formatExamField(examFieldDef('topic')!, exam, tr as any)).toBe('–');
  });

  it('orders fields as the form does and drops unknown names', () => {
    expect(orderedFields(['logo', 'nope', 'title', 'klasse']).map((f) => f.name)).toEqual(['title', 'klasse', 'logo']);
  });
});
