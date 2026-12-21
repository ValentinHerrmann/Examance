// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';
import type { StudentRecord } from '../../src/lib/db/schema';

const left: StudentRecord = { examId: 'x', pseudonymHmac: 'h-left', pseudonymVersion: 2, studentName: 'Muster, Max', piiCt: new Uint8Array(0), piiIv: new Uint8Array(12) };
vi.mock('../../src/lib/courses/courseRoster', () => ({ loadRoster: vi.fn(async () => ({ courses: [{ id: 'c1', title: '10a' }], students: [], enrolments: [] })), membersOf: vi.fn(() => []) }));
vi.mock('../../src/lib/courses/examSync', () => ({
  applyExamSync: vi.fn(async () => undefined),
  planExamSync: vi.fn(() => ({ add: [], addTicked: [], update: [], kept: [], left: [{ row: left, member: {}, scanned: false }] })),
}));

const { default: ExamSyncDialog } = await import('../../src/lib/components/courses/ExamSyncDialog.svelte');

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

describe('ExamSyncDialog (#468)', () => {
  it('does not tick students who left the course for removal', async () => {
    render(ExamSyncDialog, { examId: 'x', courseId: 'c1', students: [left], hasSubmission: () => false, onDone: vi.fn(), onClose: vi.fn() });
    const box = await screen.findByRole('checkbox', { name: translate('courses.sync.removeLeft', { name: 'Muster, Max' }) });
    expect((box as HTMLInputElement).checked).toBe(false);
  });
});
