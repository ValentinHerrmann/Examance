import { describe, expect, it } from 'vitest';
import type { ModuleName, ModuleState } from '../src/lib/stores/capabilities';
import { applyModuleSwitch, courseTabsShown, moduleDepth, moduleEnabledIn, moduleNeeds, modulesForPath } from '../src/lib/modules/modules';
import { courseStartHref } from '../src/lib/utils/links';
import { continueStep, nextStep } from '../src/lib/exam/examProgress';
import { examNavItems, stepNumber } from '#lib/exam/steps';
import { shownTasks, type HomeTask } from '../src/lib/home/homeData';

// Mirrors MODULE_NEEDS in backend/app/services/app_modules.py.
const CATALOGUE: [ModuleName, ModuleName[]][] = [
  ['courses', []], ['gradebook', ['courses']], ['participation', ['courses']], ['seating_plans', ['courses']],
  ['criterion_sheets', []], ['sheet_planning', ['criterion_sheets', 'courses']], ['team_signup', ['sheet_planning']],
  ['grading', []], ['analytics', ['grading']], ['scans', ['grading']], ['omr', ['scans']], ['onscreen_grading', ['scans']],
  ['result_sharing', []], ['objections', ['result_sharing', 'onscreen_grading']], ['exam_timer', []],
];
const STATES: ModuleState[] = CATALOGUE.map(([name, needs]) => ({ name, parent: needs[0] ?? null, needs, blocked: false, choice: null, enabled: true }));
const off = (...names: ModuleName[]) => (name: ModuleName) => !names.includes(name);

describe('app modules (issue #219)', () => {
  it('reads everything as on before the server answered', () => {
    expect(moduleEnabledIn(null, 'omr')).toBe(true);
    const omr = STATES.find((m) => m.name === 'omr')!;
    expect(moduleEnabledIn({ accountId: 'a', storageMode: null, allowedStorageModes: [], features: {}, modules: [{ ...omr, enabled: false }] }, 'omr')).toBe(false);
  });

  it('switches on what a module needs and off what needs it', () => {
    expect(applyModuleSwitch(STATES, {}, 'omr', true)).toEqual({ omr: true, scans: true, grading: true });
    expect(applyModuleSwitch(STATES, {}, 'objections', true)).toEqual({ objections: true, result_sharing: true, onscreen_grading: true, scans: true, grading: true });
    expect(applyModuleSwitch(STATES, { omr: true }, 'scans', false)).toEqual({ omr: false, scans: false, onscreen_grading: false, objections: false });
    expect(moduleNeeds(STATES, 'team_signup')).toEqual(['courses', 'criterion_sheets', 'sheet_planning']);
    expect(moduleDepth(STATES, 'omr')).toBe(2);
  });

  it('maps pages to the modules they need', () => {
    expect(modulesForPath('/exam/x/grade/mc')).toEqual(['scans', 'omr']);
    expect(modulesForPath('/exam/x/grade/full')).toEqual(['scans', 'onscreen_grading']);
    expect(modulesForPath('/exam/x/grade', '?submissionId=s')).toEqual(['scans', 'onscreen_grading']);
    expect(modulesForPath('/exam/x/grade', '?ungraded=1')).toEqual(['scans']);
    expect(modulesForPath('/exam/x/review')).toEqual(['scans', 'result_sharing']);
    // Open objections stay answerable after their module was switched off.
    expect(modulesForPath('/exam/x/review/objections')).toEqual([]);
    expect(modulesForPath('/exam/x/grade', '?exercise=a&objections=1')).toEqual([]);
    expect(modulesForPath('/exam/x/grade', '?submissionId=s&objections=1')).toEqual([]);
    expect(modulesForPath('/exam/x/print')).toEqual([]);
    expect(modulesForPath('/courses/c/sheets/g')).toEqual(['courses', 'criterion_sheets']);
    expect(modulesForPath('/courses/c/grades/sheets/g')).toEqual(['courses', 'criterion_sheets']);
    expect(modulesForPath('/courses/c/grades')).toEqual(['courses', 'gradebook']);
    expect(modulesForPath('/courses/c/seating')).toEqual(['courses', 'seating_plans']);
    expect(modulesForPath('/rubrics')).toEqual(['criterion_sheets']);
    expect(modulesForPath('/exams')).toEqual([]);
  });

  it('numbers paper grading as an ordinary step without scans', () => {
    const moduleOn = off('scans', 'omr', 'onscreen_grading');
    expect(examNavItems('e', '/exam/e', true, moduleOn).map((i) => i.step)).not.toContain('scan');
    expect(stepNumber('manual', moduleOn)).toBe('5');
    expect(stepNumber('results', moduleOn)).toBe('6');
    expect(examNavItems('e', '/exam/e', true, moduleOn).find((i) => i.step === 'manual')?.branch).toBeUndefined();
    expect(stepNumber('manual')).toBe('B');
  });

  it('puts scanning before typing the points when grading with pen', () => {
    const moduleOn = off('onscreen_grading', 'objections');
    expect(stepNumber('scan', moduleOn)).toBe('5');
    expect(stepNumber('grade', moduleOn)).toBe('6');
    expect(stepNumber('manual', moduleOn)).toBe('7');
    expect(nextStep('grade', true, moduleOn)).toBe('manual');
    // Without MC detection the grade step has no tab left.
    const noMc = off('onscreen_grading', 'objections', 'omr');
    expect(examNavItems('e', '/exam/e', true, noMc).map((i) => i.step)).not.toContain('grade');
    expect(nextStep('scan', true, noMc)).toBe('manual');
  });

  it('shows the course tabs of the modules that are on and opens a course on the first', () => {
    const sheetsOnly = (name: ModuleName) => name === 'courses' || name === 'criterion_sheets';
    expect(courseTabsShown(() => true)).toEqual(['grades', 'sheets', 'participation', 'seating', 'students']);
    expect(courseTabsShown(sheetsOnly)).toEqual(['sheets', 'students']);
    expect(courseStartHref('c', 3, courseTabsShown(sheetsOnly)[0])).toBe('/courses/c/sheets');
    expect(courseStartHref('c', 0, 'sheets')).toBe('/courses/c');
  });

  it('ends the flow at Print without grading', () => {
    const moduleOn = off('grading', 'scans', 'omr', 'onscreen_grading', 'analytics', 'objections');
    expect(nextStep('print', true, moduleOn)).toBe('export');
    expect(continueStep({ content: { done: true }, students: { done: true }, print: { done: true } }, true, moduleOn)).toBe('print');
  });

  it('drops home tasks of switched-off modules and sends ungraded scans to typing without on-screen grading', () => {
    const tasks: HomeTask[] = [
      { kind: 'ungraded', count: 1, href: '/a', paperHref: '/a/manual' },
      { kind: 'retention', count: 1, href: '/exams' },
      { kind: 'objections', count: 2, href: '/b' },
      { kind: 'week', count: 1, href: '/c', modules: ['courses', 'criterion_sheets', 'sheet_planning'] },
    ];
    expect(shownTasks(tasks, off('scans', 'objections')).map((t) => t.kind)).toEqual(['retention', 'objections', 'week']);
    expect(shownTasks(tasks, off('sheet_planning')).map((t) => t.kind)).toEqual(['ungraded', 'retention', 'objections']);
    expect(shownTasks(tasks, off('onscreen_grading'))[0].href).toBe('/a/manual');
  });
});
