import { describe, expect, it } from 'vitest';
import type { ModuleName, ModuleState } from '../src/lib/stores/capabilities';
import { applyModuleSwitch, moduleDepth, moduleEnabledIn, modulesForPath } from '../src/lib/modules/modules';
import { continueStep, nextStep } from '../src/lib/exam/examProgress';
import { examNavItems, stepNumber } from '../src/lib/components/layout/examNavItems';
import { shownTasks, type HomeTask } from '../src/lib/home/homeData';

const TREE: [ModuleName, ModuleName | null][] = [
  ['courses', null], ['gradebook', 'courses'], ['participation', 'courses'],
  ['grading', null], ['scan_grading', 'grading'], ['omr', 'scan_grading'], ['analytics', 'grading'],
  ['result_sharing', null], ['objections', 'result_sharing'], ['exam_timer', null],
];
const STATES: ModuleState[] = TREE.map(([name, parent]) => ({ name, parent, blocked: false, choice: null, enabled: true }));
const off = (...names: ModuleName[]) => (name: ModuleName) => !names.includes(name);

describe('app modules (issue #219)', () => {
  it('reads everything as on before the server answered', () => {
    expect(moduleEnabledIn(null, 'omr')).toBe(true);
    expect(moduleEnabledIn({ accountId: 'a', storageMode: null, allowedStorageModes: [], features: {}, modules: [{ ...STATES[5], enabled: false }] }, 'omr')).toBe(false);
  });

  it('switches parents on with a child and children off with a parent', () => {
    expect(applyModuleSwitch(STATES, {}, 'omr', true)).toEqual({ omr: true, scan_grading: true, grading: true });
    expect(applyModuleSwitch(STATES, { omr: true }, 'grading', false)).toEqual({ omr: false, grading: false, scan_grading: false, analytics: false });
    expect(moduleDepth(STATES, 'omr')).toBe(2);
  });

  it('maps pages to the modules they need', () => {
    expect(modulesForPath('/exam/x/grade/mc')).toEqual(['scan_grading', 'omr']);
    expect(modulesForPath('/exam/x/review/objections')).toEqual(['grading', 'result_sharing', 'objections']);
    expect(modulesForPath('/exam/x/print')).toEqual([]);
    expect(modulesForPath('/courses/c/participation')).toEqual(['courses', 'participation']);
    expect(modulesForPath('/rubrics')).toEqual(['courses', 'gradebook']);
    expect(modulesForPath('/exams')).toEqual([]);
  });

  it('numbers paper grading as an ordinary step without scan grading', () => {
    const moduleOn = off('scan_grading', 'omr');
    expect(examNavItems('e', '/exam/e', true, moduleOn).map((i) => i.step)).not.toContain('scan');
    expect(stepNumber('manual', moduleOn)).toBe('5');
    expect(stepNumber('results', moduleOn)).toBe('6');
    expect(examNavItems('e', '/exam/e', true, moduleOn).find((i) => i.step === 'manual')?.branch).toBeUndefined();
    expect(stepNumber('manual')).toBe('B');
  });

  it('ends the flow at Print without grading', () => {
    const moduleOn = off('grading', 'scan_grading', 'omr', 'analytics');
    expect(nextStep('print', true, moduleOn)).toBe('export');
    expect(continueStep({ content: { done: true }, students: { done: true }, print: { done: true } }, true, moduleOn)).toBe('print');
  });

  it('drops home tasks of switched-off modules', () => {
    const tasks: HomeTask[] = [
      { kind: 'ungraded', count: 1, href: '/a' },
      { kind: 'retention', count: 1, href: '/exams' },
      { kind: 'objections', count: 2, href: '/b' },
    ];
    expect(shownTasks(tasks, off('scan_grading', 'objections')).map((t) => t.kind)).toEqual(['retention']);
  });
});
