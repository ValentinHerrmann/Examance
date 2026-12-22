import { describe, expect, it } from 'vitest';
import type { LayoutReportDetail } from '#lib/api/layoutReports';
import type { ExamRecord } from '#lib/db/schema';
import { buildExamLatex } from '#lib/exam/examDocument';
import { layoutReportIssueUrl, layoutReportMarkdown } from '#lib/layout-report/markdown';
import { publicExam, publicTexName } from '#lib/layout-report/publicText';

const REPO = 'https://github.com/example/repo';
const BODY = String.raw`\begin{Aufgabe}{Terme}
Berechne $10a + 7b$ mit \foo.
\end{Aufgabe}`;

function report(overrides: Partial<LayoutReportDetail> = {}): LayoutReportDetail {
  return {
    id: 'r1',
    reporter_email: 'max_mustermann@schule.example',
    source_kind: 'exam',
    source_title: 'Titel der Prüfung',
    status: 'open',
    allow_publication: true,
    problem: 'Das Bild ragt über den Rand',
    created_at: '2026-12-01T10:00:00Z',
    resolved_at: null,
    engine: 'browser',
    app_version: '1.0.0',
    expected: 'Fragen an Max_Mustermann@schule.example',
    compile_error: null,
    resolution_note: null,
    files: [],
    ...overrides,
  } as LayoutReportDetail;
}

/** The two exam files a report carries: the full one and its public copy. */
function examFiles(fields: Partial<ExamRecord> = {}, body = BODY) {
  const exam: ExamRecord = {
    id: 'abcdef12-0000-0000-0000-000000000000', teacherId: 't', title: 'Titel der Prüfung', fach: 'Fachname', testart: 'Artname', lehrernachname: 'Özdemir', klasse: '10a', grade: '10',
    datum: '2026-11-30', durationMinutes: 47, nr: '77', infoText: '', topic: 'Themenname', versionLabel: 'Versionsname', versionDatum: '2026-12-02', pageCodes: true, extraPages: 1,
    extraNotes: { title: 'Kopfzeile Klein', description: 'Abgabe bei Frau Klein', minHeightCm: 2, maxHeightCm: 9 },
    ...fields,
  };
  const build = (e: ExamRecord) => buildExamLatex(e, body, 'sans,punkte', []);
  return [{ filename: 'exam.tex', source: build(exam) }, { filename: publicTexName('exam.tex'), source: build(publicExam(exam)) }];
}

const HEADER = /Özdemir|10a Kurs|Fachname|Artname|2026-11-30|30\.11|02\.12|\b47\b|\b77\b|ABCDEF|Titel der Prüfung|Themenname|Versionsname|Klein|Raum|Aufsicht/;

describe('GitHub text of a layout report', () => {
  it.each([
    ['plain values', ''],
    ['an extra brace', 'Viel Erfolg :} Raum B12, Aufsicht Frau Klein'],
    ['an extra brace before a line break', 'Viel Erfolg :}\nRaum B12\nAufsicht Frau Klein'],
    ['a brace in \\verb', String.raw`\verb|}| Raum B12`],
    ['a percent sign, a backslash and an open brace', String.raw`50 % { Raum B12 \\ Aufsicht \ `],
    ['a document start', '\\begin{document}\nRaum B12\n\\Nr{1}'],
  ])('has only placeholders in the header for %s', (_name, infoText) => {
    for (const latexTitles of [false, true]) {
      const text = layoutReportMarkdown(report(), examFiles({ infoText, latexTitles, course: String.raw`10a Kurs} \ % ü`, lehrernachname: String.raw`M\"uller } Özdemir` }));
      expect(text).not.toMatch(HEADER);
      expect(text).not.toContain('uller');
      for (const line of ['\\Lehrernachname{Name}', '\\Klasse{Class}', '\\Datum{Date}', '\\Info{}', '\\Fach{Subject}', '\\Testart{Exam}', '\\Nr{1}', '\\Gruppe{A}', '\\ExamNotes{Notes}{}', '\\Zusatzseiten{1}{Notes}{}']) expect(text).toContain(line);
      expect(text).toContain(BODY);
    }
  });

  it('reads the file name of the public copy only', () => {
    const text = layoutReportMarkdown(report(), examFiles());
    expect(text).toContain('LaTeX source: exam-public.tex');
    expect(text).not.toContain('LaTeX source: exam.tex');
  });

  it('says so when an exam report has no public copy', () => {
    const text = layoutReportMarkdown(report(), examFiles().slice(0, 1));
    expect(text).not.toContain('documentclass');
    expect(text).toContain('LaTeX source left out');
  });

  it('gives kind and place of an error in the exercises', () => {
    const files = examFiles({ infoText: 'Raum B12\nAufsicht\nFrau Klein' });
    const at = (i: number) => files[i].source.split('\n').findIndex((l) => l.includes(String.raw`\foo`)) + 1;
    const compile_error = `Aufgabe „Terme“, Zeile 1:\n! Undefined control sequence.\nl.${at(0)} ...echne $10a + 7b$ mit \\foo\n    .`;
    const text = layoutReportMarkdown(report({ compile_error }), files);
    expect(at(1)).not.toBe(at(0));
    expect(text).toContain(`Undefined control sequence.\nexam-public.tex, line ${at(1)}: Berechne $10a + 7b$ mit \\foo.`);
  });

  it.each([
    ['a header macro', '! Undefined control sequence.\n\\Infotext ->Raum B12 Frau Klein \\foo\nl.6 \\Info{Raum B12 Frau Klein \\foo\n   }'],
    ['an argument line', '! Undefined control sequence.\n<argument> 10a Kurs Klein \\foo\nl.12 \\Klasse{10a Kurs Klein \\foo}'],
    ['a shortened line', '! Undefined control sequence.\nl.7 ...aum B12\n   Aufsicht Frau Klein'],
    ['a line the file does not have', '! Undefined control sequence.\nl.9999 Raum B12'],
  ])('leaves out the place for %s', (_name, compile_error) => {
    const text = layoutReportMarkdown(report({ compile_error }), examFiles({ infoText: 'Hallo\nRaum B12\nAufsicht Frau Klein \\foo' }));
    expect(text).toContain('Undefined control sequence.\nPosition left out.');
    expect(text).not.toMatch(HEADER);
    expect(text).not.toContain('aum B12');
  });

  it('reduces messages that quote text to their kind', () => {
    const compile_error = '! LaTeX Error: Environment Raum B12 undefined.\nl.9999 x\n\n! Package tikz Error: Klein.\nl.9999 x\n! Argument of \\Klein has an extra }.';
    const text = layoutReportMarkdown(report({ compile_error }), examFiles());
    expect(text).toContain('LaTeX error (message left out)');
    expect(text).toContain('Package error (message left out)');
    expect(text).toContain('TeX error (message left out)');
    expect(text).not.toMatch(HEADER);
    expect(layoutReportMarkdown(report({ compile_error: 'Datei Klein.png fehlt' }), examFiles())).toContain('Error message left out.');
  });

  it('applies to the link too, shortened text included', () => {
    const compile_error = '! LaTeX Error: Klein.\nl.9999 Raum';
    const link = (body?: string) => {
      const url = layoutReportIssueUrl(REPO, report({ compile_error }), examFiles({ infoText: 'Raum B12' }, body));
      return decodeURIComponent(url.slice(url.indexOf('?')));
    };
    expect(link('x'.repeat(9000))).toContain('too long for the link');
    for (const text of [link(), link('x'.repeat(9000))]) {
      expect(text).toContain('title=Layout: Das Bild ragt');
      expect(text).not.toMatch(HEADER);
      expect(text).not.toMatch(/mustermann/i);
    }
  });

  it('keeps an exercise sheet as it is, except for the e-mail address', () => {
    const files = [{ filename: 'exercise.tex', source: `${BODY}\n% max\\_mustermann@schule.example` }];
    const text = layoutReportMarkdown(report({ source_kind: 'exercise', compile_error: '! Undefined control sequence.\nl.2 Berechne $10a + 7b$ mit \\foo\n  .' }), files);
    expect(text).toContain(BODY);
    expect(text).toContain('exercise.tex, line 2: Berechne');
    expect(text).not.toMatch(/mustermann/i);
  });
});
