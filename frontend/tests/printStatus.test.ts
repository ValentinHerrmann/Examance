import { describe, expect, it } from 'vitest';
import { printStamps, printStatus, withPrintCheck, withPrintMade, withPrintPlan, type StepChecks } from '../src/lib/exam/examChecks';

const stamps = printStamps('content', 'students');
const made = (...ids: ('exam' | 'qr' | 'copies' | 'solution')[]) => ids.reduce<StepChecks>((checks, id) => withPrintMade(checks, id, stamps[id]), {});

describe('printStatus', () => {
  it('is open while a planned file is missing', () => {
    expect(printStatus({}, stamps)).toEqual({ count: 0, total: 2, done: false });
    expect(printStatus(made('exam'), stamps).ready).toBeUndefined();
  });

  it('is ready, not done, once every planned file is made', () => {
    expect(printStatus(made('exam', 'qr'), stamps)).toEqual({ count: 0, total: 2, done: false, ready: true });
  });

  it('stays ready while some jobs are ticked, also ones ticked before files were recorded', () => {
    const ticked = withPrintCheck(made('qr'), 'exam', stamps.exam);
    expect(printStatus(ticked, stamps)).toEqual({ count: 1, total: 2, done: false, ready: true });
  });

  it('is done, no longer ready, when all are ticked', () => {
    const all = withPrintCheck(withPrintCheck(made('exam', 'qr'), 'exam', stamps.exam), 'qr', stamps.qr);
    expect(printStatus(all, stamps)).toEqual({ count: 2, total: 2, done: true });
  });

  it('is open again after the exam or the plan changed', () => {
    const ready = made('exam', 'qr');
    expect(printStatus(ready, printStamps('changed', 'students')).ready).toBeUndefined();
    expect(printStatus(withPrintPlan(ready, { solution: true }), stamps)).toEqual({ count: 0, total: 3, done: false });
  });

  it('drops files that were arranged or ordered differently, and only those', () => {
    const ready = made('exam', 'qr', 'copies', 'solution');
    expect(withPrintPlan(ready, { solution: false, booklet: 'printer' }).printMade).toEqual({ qr: stamps.qr, solution: stamps.solution });
    expect(withPrintPlan(ready, { solution: false, copiesOrder: 'perVersion' }).printMade).toEqual({ exam: stamps.exam, qr: stamps.qr, solution: stamps.solution });
    expect(withPrintPlan(ready, { solution: true, booklet: 'impose', copiesOrder: 'roster' }).printMade).toEqual(ready.printMade);
  });
});
