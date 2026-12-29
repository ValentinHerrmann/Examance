// @vitest-environment jsdom
/** "Create print files" records the task sheet as made, so the step can tell "files up to date" from "open". */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StepChecks } from '../../src/lib/exam/examChecks';

const saved = vi.hoisted(() => ({ checks: [] as unknown[] }));
vi.mock('#lib/exam/examChecksService', () => ({ saveExamChecks: async (_id: string, base: StepChecks, update: (c: StepChecks) => StepChecks) => { const next = update(base); saved.checks.push(next); const { examChecksState } = await import('../../src/lib/stores/shell'); examChecksState.update((s) => s && { ...s, checks: next }); } }));
vi.mock('#lib/exam/examPreview', () => ({ compileExtraSheet: async () => ({ pdfBytes: new Uint8Array() }) }));
vi.mock('#lib/latex/pdfPreview', () => ({ pdfBytesToUrl: () => 'blob:x' }));
vi.mock('#lib/components/exam/PrintJobRow.svelte', async () => ({ default: (await import('./stubs/WorkspaceStub.svelte')).default }));
vi.mock('#lib/components/exam/PrintSingleStudents.svelte', async () => ({ default: (await import('./stubs/WorkspaceStub.svelte')).default }));

const { default: PrintPlan } = await import('../../src/lib/components/exam/PrintPlan.svelte');
const { examChecksState } = await import('../../src/lib/stores/shell');
const { printSettingsOf } = await import('../../src/lib/exam/printLayout');
const { translate } = await import('../../src/lib/i18n');

const refresh = vi.fn(async () => {});
const plan = (pdf: 'current' | 'stale' | 'none') =>
  render(PrintPlan, {
    examId: 'e', exam: { title: 'KA' }, exerciseCount: 1, entries: [], entriesError: '', hasMc: false, copiesUnavailable: null,
    preview: { pdf, solution: 'none', omr: 'none', busy: false, version: 1 } as never,
    loadExamPdf: async () => new Uint8Array(), downloadPdf: async () => {}, compile: async () => {}, refresh, createFilled: true, sourcesStamp: 'c1',
    print: printSettingsOf({ stickerSpots: 'cover', printLayout: 'duplex' } as never), onPrintChange: async () => {},
  });

beforeEach(() => {
  saved.checks = [];
  examChecksState.set({ examId: 'e', checks: {}, stamps: { content: 'c1', students: 's1' } });
  vi.stubGlobal('URL', Object.assign(URL, { revokeObjectURL: () => {} }));
});
afterEach(cleanup);

it('records the current task sheet as made for the current content', async () => {
  plan('current');
  await fireEvent.click(screen.getByRole('button', { name: translate('exam.print.prepare') }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  await waitFor(() => expect(saved.checks).toEqual([{ printMade: { exam: 'c1' } }]));
});

it('records nothing when the compile left the sheet outdated', async () => {
  plan('stale');
  const button = screen.getByRole<HTMLButtonElement>('button', { name: translate('exam.print.prepare') });
  await fireEvent.click(button);
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(saved.checks).toEqual([]);
});

it('records a sheet that is already compiled for the current content without a click', async () => {
  plan('current');
  await waitFor(() => expect(saved.checks).toEqual([{ printMade: { exam: 'c1' } }]));
});

it('keeps a valid mark when only the compile cache misses (app update, other engine, other device)', async () => {
  examChecksState.set({ examId: 'e', checks: { printMade: { exam: 'c1', qr: 's1' } }, stamps: { content: 'c1', students: 's1' } });
  plan('stale');
  expect(await screen.findByText(translate('exam.print.ready.pdfCurrent'))).toBeTruthy();
  expect(saved.checks).toEqual([]);
});

it('calls a stale sheet without a mark outdated', async () => {
  plan('stale');
  expect(await screen.findByText(translate('exam.print.ready.pdfStale'))).toBeTruthy();
});

it('calls files of an earlier visit current instead of asking to create them', async () => {
  examChecksState.set({ examId: 'e', checks: { printMade: { exam: 'c1', qr: 's1' } }, stamps: { content: 'c1', students: 's1' } });
  plan('none');
  expect(await screen.findByText(translate('exam.print.ready.pdfCurrent'))).toBeTruthy();
  expect(saved.checks).toEqual([]);
});

it('changes no mark while the sidebar knows another state of the exam', async () => {
  examChecksState.set({ examId: 'e', checks: { printMade: { exam: 'c2' } }, stamps: { content: 'c2', students: 's1' } });
  plan('stale');
  await Promise.resolve();
  expect(saved.checks).toEqual([]);
});
