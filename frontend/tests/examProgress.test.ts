import { describe, expect, it } from 'vitest';
import { continueStep, examProgress, filledButton, nextStep, type StepTaskInput } from '../src/lib/exam/examProgress';
import { EXAM_STEPS, examNavItems, stepNumber, type ExamStep } from '#lib/exam/steps';

describe('examProgress', () => {
  it('leaves unknown counts out instead of showing 0', () => {
    const p = examProgress({ exerciseCount: 3 });
    expect(p.content).toEqual({ count: 3, done: true });
    expect(p.scan).toBeUndefined();
    expect(p.grade).toBeUndefined();
    expect(p.review).toBeUndefined();
  });

  it('marks grading done only when every submission is graded', () => {
    expect(examProgress({ submissionCount: 4, gradedCount: 3 }).grade).toEqual({ count: 1, done: false });
    expect(examProgress({ submissionCount: 4, gradedCount: 4 }).grade?.done).toBe(true);
    expect(examProgress({ submissionCount: 0, gradedCount: 0 }).grade?.done).toBe(false);
  });

  it('counts open MC items and AI suggestions into the grading step (issue #236)', () => {
    expect(examProgress({ submissionCount: 4, gradedCount: 3, mc: { count: 2, done: false } }).grade).toEqual({ count: 3, done: false });
    expect(examProgress({ submissionCount: 4, gradedCount: 4, mc: { count: 1, total: 5, done: false } }).grade).toEqual({ count: 4, done: false });
    expect(examProgress({ submissionCount: 4, gradedCount: 4, mc: { count: 0, done: true } }).grade?.done).toBe(true);
  });

  it('reports results that did not arrive as an alert', () => {
    expect(examProgress({ sharedCount: 5, notReached: 2 }).review).toEqual({ count: 5, done: true, alert: 2 });
  });
});

describe('step order', () => {
  it('follows the sidebar order', () => {
    expect(nextStep('overview')).toBe('content');
    expect(nextStep('manual')).toBe('results');
    // Digital and paper grading are alternatives: Next after digital grading goes to Results.
    expect(nextStep('grade')).toBe('results');
    expect(nextStep('print')).toBe('scan');
    expect(nextStep('results')).toBe('review');
    expect(nextStep('review')).toBe('export');
    expect(nextStep('export')).toBeNull();
  });

  it('continues at the first unfinished step', () => {
    expect(continueStep(examProgress({ exerciseCount: 0 }))).toBe('content');
    expect(continueStep(examProgress({ exerciseCount: 2, studentCount: 20, print: { done: true }, submissionCount: 0, gradedCount: 0 }))).toBe('scan');
    expect(continueStep(examProgress({ exerciseCount: 2, print: { done: true }, submissionCount: 3, gradedCount: 1 }))).toBe('grade');
    expect(continueStep(examProgress({ exerciseCount: 2, studentCount: 3, print: { done: true }, submissionCount: 3, gradedCount: 3 }))).toBe('results');
  });
});

describe('step numbers', () => {
  it('numbers branch A with letters, B without a number, and counts on after A', () => {
    expect(stepNumber('overview')).toBeNull();
    expect(stepNumber('content')).toBe('1');
    expect(stepNumber('layout')).toBe('2');
    expect(stepNumber('students')).toBe('3');
    expect(stepNumber('print')).toBe('4');
    expect(stepNumber('scan')).toBe('5A');
    expect(stepNumber('grade')).toBe('6A');
    expect(stepNumber('manual')).toBe('B');
    expect(stepNumber('results')).toBe('7');
    expect(stepNumber('review')).toBe('8');
    expect(stepNumber('export')).toBe('9');
  });
});

describe('paper grading (digitalGrading false)', () => {
  it('goes from Layout to Students and from Print straight to Paper grading', () => {
    expect(nextStep('content')).toBe('layout');
    expect(nextStep('layout')).toBe('students');
    expect(nextStep('print', false)).toBe('manual');
    expect(nextStep('print', true)).toBe('scan');
    expect(nextStep('print')).toBe('scan');
  });

  it('leads from the greyed-out scan branch to Paper grading, not past it', () => {
    expect(nextStep('scan', false)).toBe('manual');
    expect(nextStep('grade', false)).toBe('manual');
    expect(nextStep('scan', true)).toBe('grade');
    expect(nextStep('grade', true)).toBe('results');
  });

  it('greys out the scan branch A, never the other steps', () => {
    const items = examNavItems('e1', '/exam/e1', false);
    expect(items).toHaveLength(EXAM_STEPS.length);
    for (const item of items) {
      expect(item.disabledReason).toBe(item.branch === 'A' ? 'exam.layout.grading.off' : undefined);
    }
    expect(examNavItems('e1', '/exam/e1', true).every((i) => !i.disabledReason)).toBe(true);
    expect(examNavItems('e1', '/exam/e1').every((i) => !i.disabledReason)).toBe(true);
  });

  it('continues past the scan branch to Results once the earlier steps are done', () => {
    const progress = examProgress({ exerciseCount: 1, studentCount: 1, print: { done: true }, submissionCount: 0, gradedCount: 0 });
    expect(continueStep(progress)).toBe('scan');
    expect(continueStep(progress, false)).toBe('results');
  });
});

describe('the one filled button of a step page', () => {
  const open = { loaded: true, status: { done: false } };
  const done = { loaded: true, status: { done: true } };
  const unreadable = { loaded: true };
  type Case = [name: string, step: ExamStep, input: StepTaskInput, filled: ReturnType<typeof filledButton>];

  const cases: Case[] = [
    ['Exercises: empty', 'content', open, 'addExercises'],
    ['Exercises: done', 'content', done, 'next'],
    ['Exercises: unreadable', 'content', unreadable, 'next'],
    ['Layout: open', 'layout', open, 'next'],
    ['Layout: done', 'layout', done, 'next'],
    ['Layout: unreadable', 'layout', unreadable, 'next'],
    ['Students: empty with courses', 'students', { ...open, courses: true }, 'chooseCourse'],
    ['Students: empty without courses', 'students', { ...open, courses: false }, 'addStudent'],
    ['Students: done', 'students', { ...done, courses: true }, 'next'],
    ['Students: unreadable', 'students', { ...unreadable, courses: true }, 'next'],
    ['Print: a file missing or outdated', 'print', open, 'createFiles'],
    ['Print: files up to date', 'print', { loaded: true, status: { done: false, ready: true } }, 'next'],
    ['Print: ticked', 'print', done, 'next'],
    ['Print: unreadable', 'print', unreadable, 'next'],
    ['Print: results only', 'print', { ...open, resultsOnly: true }, 'next'],
    ['Print: graded on paper still prints', 'print', { ...open, digitalGrading: false }, 'createFiles'],
    ['Scans: empty', 'scan', open, 'upload'],
    ['Scans: upload running', 'scan', { ...open, busy: true }, null],
    ['Scans: another upload running', 'scan', { ...done, busy: true }, null],
    ['Scans: done', 'scan', done, 'next'],
    ['Scans: unreadable', 'scan', unreadable, 'next'],
    ['Scans: graded on paper', 'scan', { ...open, digitalGrading: false }, 'next'],
    ['Digital grading: no scans', 'grade', { ...open, noScans: true }, 'toScans'],
    ['Digital grading: open work', 'grade', open, 'gradeNext'],
    ['Digital grading: done', 'grade', done, 'next'],
    ['Digital grading: unreadable', 'grade', unreadable, 'next'],
    ['Digital grading: graded on paper', 'grade', { ...open, noScans: true, digitalGrading: false }, 'next'],
    ['Paper grading: empty or open', 'manual', open, 'import'],
    ['Paper grading: done', 'manual', done, 'next'],
    ['Paper grading: unreadable', 'manual', unreadable, 'next'],
    ['Paper grading: graded on paper', 'manual', { ...open, digitalGrading: false }, 'import'],
    ['Review: nothing sent', 'review', open, 'send'],
    ['Review: sent', 'review', done, 'next'],
  ];
  it.each(cases)('%s', (_name, step, input, filled) => {
    expect(filledButton(step, input)).toBe(filled);
  });

  it('is none while the step is loading, whatever is known already', () => {
    for (const { step } of EXAM_STEPS) expect(filledButton(step, { loaded: false, status: { done: true }, digitalGrading: false })).toBeNull();
  });

  it('keeps a printed-files-ready step as the one to continue with', () => {
    const progress = examProgress({ exerciseCount: 1, studentCount: 1, print: { count: 0, total: 2, done: false, ready: true }, submissionCount: 0, gradedCount: 0 });
    expect(continueStep(progress)).toBe('print');
  });
});
