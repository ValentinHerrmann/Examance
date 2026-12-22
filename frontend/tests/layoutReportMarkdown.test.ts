import { describe, expect, it } from 'vitest';
import type { LayoutReportDetail } from '#lib/api/layoutReports';
import type { ExamRecord } from '#lib/db/schema';
import { buildExamLatex } from '#lib/exam/examDocument';
import { layoutReportIssueUrl, layoutReportMarkdown } from '#lib/layout-report/markdown';
import { neutralTexHeader } from '#lib/layout-report/publicText';

const REPO = 'https://github.com/example/repo';

function report(overrides: Partial<LayoutReportDetail> = {}): LayoutReportDetail {
  return {
    id: 'r1',
    reporter_email: 'o.oezdemir@schule.example',
    source_kind: 'exam',
    source_title: 'Geheimer Titel',
    status: 'open',
    allow_publication: true,
    problem: 'Özdemirs Name ragt über den Rand',
    created_at: '2026-12-01T10:00:00Z',
    resolved_at: null,
    engine: 'browser',
    app_version: '1.0.0',
    expected: 'Rückfragen an o.oezdemir@schule.example',
    compile_error: null,
    resolution_note: null,
    files: [{ id: 'f1', filename: 'exam.pdf', mime_type: 'application/pdf', byte_size: 1 }],
    ...overrides,
  } as LayoutReportDetail;
}

function examTex(fields: Partial<ExamRecord>, body = String.raw`\begin{Aufgabe}{Terme}Berechne $10a + 7b$.\end{Aufgabe}`): string {
  const exam = { id: 'e1', fach: 'Mathematik', lehrernachname: 'Özdemir', klasse: '10a', datum: '2026-11-30', nr: '7', infoText: '', ...fields } as unknown as ExamRecord;
  return buildExamLatex(exam, body, 'sans,punkte', []);
}

const files = (source: string) => [{ filename: 'exam.tex', source }];
const linkText = (url: string) => decodeURIComponent(url.slice(url.indexOf('?')));

describe('GitHub text of a layout report', () => {
  it('prints neutral header fields and keeps the exercises', () => {
    const tex = examTex({ latexTitles: true, lehrernachname: String.raw`Dr. {\textbf{Özdemir}}`, infoText: String.raw`Raum {\large B12} % 50 } Punkte
Viel Erfolg` });
    const text = layoutReportMarkdown(report(), files(tex));
    for (const personal of ['Özdemir', 'B12', 'Viel Erfolg', '2026-11-30', '30.11', 'o.oezdemir@', 'Geheimer Titel']) expect(text).not.toContain(personal);
    expect(text).toContain(String.raw`\Lehrernachname{Name}`);
    expect(text).toContain(String.raw`\Klasse{Class}`);
    expect(text).toContain(String.raw`\Datum{Date}`);
    expect(text).toContain(String.raw`\Info{}`);
    expect(text).toContain(String.raw`\Fach{Mathematik}`);
    expect(text).toContain('Berechne $10a + 7b$.');
    expect(text).toContain('Names Name ragt über den Rand');
  });

  it('applies to the link too, title and shortened text included', () => {
    const short = linkText(layoutReportIssueUrl(REPO, report(), files(examTex({}))));
    const long = linkText(layoutReportIssueUrl(REPO, report(), files(examTex({}, 'x'.repeat(9000)))));
    expect(long).toContain('too long for the link');
    for (const text of [short, long]) {
      expect(text).toContain('title=Layout: Names Name ragt');
      expect(text).not.toMatch(/Özdemir|oezdemir/);
    }
  });

  it('covers header lines quoted in the error message', () => {
    const compile_error = ['! Undefined control sequence.', String.raw`l.12 \Klasse{10a \foo`, '                     Kurs 3}', '? next line', 'l.9 Özdemir'].join('\n');
    const text = layoutReportMarkdown(report({ compile_error }), files(examTex({})));
    expect(text).toContain('l.12 \\Klasse{Class}\n? next line\nl.9 Name');
    expect(text).not.toContain('Kurs 3');
  });

  it('replaces whole words only, never macros or longer words', () => {
    const tex = examTex({ lehrernachname: 'Frau Graph' }, String.raw`\Graph{1} Graphen Frau Graph, Graph`);
    expect(layoutReportMarkdown(report(), files(tex))).toContain(String.raw`\Graph{1} Graphen Name, Name`);
  });

  it('leaves out a file whose header cannot be read', () => {
    const text = layoutReportMarkdown(report(), files(String.raw`\Klasse{10a \Datum{heute}`));
    expect(text).not.toContain('10a');
    expect(text).toContain('LaTeX source exam.tex is not included');
  });

  it('reads header fields in comments and leaves similar macros alone', () => {
    expect(neutralTexHeader('% \\Klasse{10a}\n\\Klassetext{x} \\Information{y} \\Nr {3}')).toBe('% \\Klasse{Class}\n\\Klassetext{x} \\Information{y} \\Nr {1}');
  });

  it('leaves an exercise without exam header unchanged', () => {
    const source = String.raw`\begin{Aufgabe}{Terme}Klasse 10a\end{Aufgabe}`;
    expect(neutralTexHeader(source)).toBe(source);
  });
});
