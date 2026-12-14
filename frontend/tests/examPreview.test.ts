import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/lib/latex/compileCache', () => ({
  compileWithCache: vi.fn(),
  getCachedFor: vi.fn(),
  getLatestForSlot: vi.fn(),
}));
vi.mock('../src/lib/repositories/exerciseResourceRepository', () => ({ exerciseResourceRepository: {} }));
vi.mock('../src/lib/latex/packageSettings', () => ({ getAccountPackages: vi.fn().mockResolvedValue([]) }));

import { buildExamLatex, buildExerciseBlocks, withExamOptions } from '../src/lib/exam/examDocument';
import { mapScorePositions } from '../src/lib/grading/omrTemplatePrep';
import type { ExamRecord } from '../src/lib/db/schema';

const base = { id: 'e1', teacherId: 't', retentionUntil: '2030-01-01', compilationStatus: 'pending', createdAt: '' } as ExamRecord;

describe('buildExamLatex subject packages (issue #341)', () => {
  it('loads tikz-uml only for an exam that uses it', () => {
    expect(buildExamLatex(base, '\\Aufgabe{X}', 'sans,punkte', [])).not.toContain('tikz-uml');
    expect(buildExamLatex(base, '\\umlclass{A}{}{}', 'sans,punkte', [])).toContain('\\RequirePackage{sty/tikz-uml}');
  });
});

describe('buildExamLatex font size (issue #402)', () => {
  it('passes a larger base size to the article class and keeps 10pt sources unchanged', () => {
    expect(buildExamLatex(base, '', 'sans,punkte', [])).toContain('\\documentclass[a4paper]{article}');
    expect(buildExamLatex({ ...base, fontSize: 12 }, '', 'sans,punkte', [])).toContain('\\documentclass[a4paper,12pt]{article}');
  });
});

describe('buildExamLatex header fields (#470)', () => {
  it('writes every teacher-typed header field as LaTeX', () => {
    const exam = { ...base, fach: 'Wirtschaft \\& Recht', lehrernachname: 'M\\"uller', testart: '$\\frac12$-Test', nr: '\\textbf{2}', course: 'Q\\textsubscript{11}', datum: '05.11.', infoText: '\\item $x^2$' };
    const tex = buildExamLatex(exam, '', 'sans,punkte', []);
    expect(tex).toContain('\\Fach{Wirtschaft \\& Recht}');
    expect(tex).toContain('\\Lehrernachname{M\\"uller}');
    expect(tex).toContain('\\Testart{$\\frac12$-Test}');
    expect(tex).toContain('\\Nr{\\textbf{2}}');
    expect(tex).toContain('\\Klasse{Q\\textsubscript{11}}');
    expect(tex).toContain('\\Info{\\item $x^2$}');
  });

  it('keeps a header field from breaking the document (stray %, unbalanced brace)', () => {
    const tex = buildExamLatex({ ...base, testart: '100% Test', fach: 'Info}' }, '', 'sans,punkte', []);
    expect(tex).toContain('\\Testart{100\\% Test}');
    expect(tex).toContain('\\Fach{Info\\}}');
  });
});

describe('buildExamLatex extra notes', () => {
  it('ends the body with \\ExamNotes, after the exercises', () => {
    const exam = { ...base, extraNotes: { title: 'Platz $\\geq$ mehr', description: '\\emph{Hinweis}', minHeightCm: 4, maxHeightCm: 12 } };
    const tex = buildExamLatex(exam, '\\Aufgabe{X}', 'sans,punkte', []);
    const macro = '\\ExamNotes{Platz $\\geq$ mehr}{\\emph{Hinweis}}{4}{12}';
    expect(tex).toContain(macro);
    expect(tex.indexOf(macro)).toBeGreaterThan(tex.indexOf('\\Aufgabe{X}'));
    expect(tex.slice(tex.indexOf(macro) + macro.length).trim()).toBe('\\end{document}');
  });

  it('omits it when off', () => {
    expect(buildExamLatex({ ...base, extraNotes: null }, '', 'sans', [])).not.toContain('\\ExamNotes');
    expect(buildExamLatex(base, '', 'sans', [])).not.toContain('\\ExamNotes');
  });

  it('gives extra pages the writing space heading, also with the rest-of-page area off (issue #228)', () => {
    const notes = { title: 'Platz \\& mehr', description: '', minHeightCm: 4, maxHeightCm: 12, fill: false };
    const tex = buildExamLatex({ ...base, extraPages: 2, extraNotes: notes }, '', 'sans,punkte', []);
    expect(tex).not.toContain('\\ExamNotes');
    expect(tex).toContain('\\Zusatzseiten{2}{Platz \\& mehr}{}');
    expect(buildExamLatex({ ...base, extraPages: 1 }, '', 'sans,punkte', [])).toContain('\\Zusatzseiten{1}{Platz für weitere Lösungen}');
    expect(buildExamLatex({ ...base, extraPages: 1 }, '', 'sans,punkte,antworten', [])).not.toContain('\\Zusatzseiten');
  });
});

describe('dotted paper and dotted answer fields (issue #314)', () => {
  const opts = (exam: Parameters<typeof withExamOptions>[1]) => withExamOptions('sans', exam).split(',');

  it('sets the paper and the answer fields on their own', () => {
    expect(opts({ paperStyle: 'dotted' })).toEqual(['sans', 'papierpunkte']);
    expect(opts({ dottedFields: true })).toEqual(['sans', 'karopunkte']);
    expect(opts({ paperStyle: 'squared', dottedFields: true })).toEqual(['sans', 'papierkaro', 'karopunkte']);
    expect(opts({})).toEqual(['sans']);
  });
});

describe('preview invalidation: every print-shaping option changes the source (issue #228)', () => {
  const notes = { title: 'Platz', description: '', minHeightCm: 4, maxHeightCm: 12 };
  const start = { ...base, pageCodes: true, stickerSpots: 'sheet', extraNotes: notes } as ExamRecord;
  const changes: [string, Partial<ExamRecord>][] = [
    ['paper style', { paperStyle: 'lined' }],
    ['dotted fields', { dottedFields: true }],
    ['extra pages', { extraPages: 2 }],
    ['rest-of-page area off', { extraNotes: { ...notes, fill: false } }],
    ['heading', { extraNotes: { ...notes, title: 'Mehr' } }],
    ['page codes', { pageCodes: false }],
    ['print layout', { printLayout: 'booklet' }],
    ['print mode', { printMode: 'copies' }],
    ['sticker spots', { stickerSpots: 'cover' }],
    ['name line', { nameLine: true }],
  ];
  const tex = (exam: ExamRecord, fill: boolean) => buildExamLatex(exam, '', 'sans,punkte', [], { fill });

  it.each(changes)('%s changes the printed sheet', (_, patch) => {
    expect(tex({ ...start, ...patch } as ExamRecord, true)).not.toBe(tex(start, true));
  });

  it('fills whole sheets only on the printed student sheet, never in the draft or the solution', () => {
    expect(tex(start, true)).toContain('fuellen');
    expect(tex(start, false)).not.toContain('fuellen');
    expect(buildExamLatex(start, '', 'sans,punkte,antworten', [], { fill: true })).not.toContain('fuellen');
  });
});

describe('score box positions (issue #187)', () => {
  const exercises = [
    { id: 'ex-1', name: 'Eins', latexBody: 'x', maxPoints: 1 },
    { id: 'mc-a', name: 'A', latexBody: '\\multi a', maxPoints: 1 },
    { id: 'mc-b', name: 'B', latexBody: '\\multi b', maxPoints: 1 },
  ] as any[];
  const groups = [{ id: 'g-1', title: 'MC', scoringText: '', memberIds: ['mc-a', 'mc-b'] }] as any[];
  const items = [
    { type: 'exercise' as const, id: 'ex-1' },
    { type: 'mc_group' as const, id: 'g-1' },
  ];

  it('gives one block per Aufgabe, an MC group carrying all its members', () => {
    expect(buildExerciseBlocks(items, exercises, [], groups).map((b) => b.exerciseIds)).toEqual([['ex-1'], ['mc-a', 'mc-b']]);
  });

  it('maps positions only when the captured exercise boxes match the blocks', () => {
    const page = (positions: number[]) => ({
      pageIndex: 0,
      pageWidthPt: 595,
      pageHeightPt: 842,
      fiducials: [],
      bubbles: [],
      scoreBoxes: positions.map((position) => ({ box: 'task' as const, position, rect: [0, 0, 1, 1] as [number, number, number, number] })),
    });
    const ids = [['ex-1'], ['mc-a', 'mc-b']];
    expect(mapScorePositions(ids, [page([1, 2])])).toEqual({ 1: ['ex-1'], 2: ['mc-a', 'mc-b'] });
    expect(mapScorePositions(ids, [page([1, 2, 3])])).toEqual({});
    expect(mapScorePositions(ids, [page([])])).toEqual({});
  });
});
