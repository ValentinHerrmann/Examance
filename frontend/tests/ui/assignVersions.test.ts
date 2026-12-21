// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { ExamRecord, StudentRecord } from '../../src/lib/db/schema';

const stored: StudentRecord[] = [];
const saved: StudentRecord[] = [];
vi.mock('../../src/lib/repositories/studentRepository', () => ({
  studentRepository: {
    getByExamId: vi.fn(async () => stored),
    save: vi.fn(async (st: StudentRecord) => {
      saved.push(st);
    }),
  },
}));
vi.mock('../../src/lib/repositories/submissionRepository', () => ({ submissionRepository: { getByExamId: vi.fn(async () => []) } }));
vi.mock('../../src/lib/utils/studentLookup', () => ({ buildSubmissionMap: vi.fn(async () => new Map()) }));

const { default: AssignVersionsDialog } = await import('../../src/lib/components/students/AssignVersionsDialog.svelte');

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const student = (id: string, extra: Partial<StudentRecord> = {}): StudentRecord => ({ examId: 'e1', pseudonymHmac: id, studentName: id, piiCt: new Uint8Array(0), piiIv: new Uint8Array(12), ...extra });
const exam = {
  id: 'e1',
  title: 'T',
  versions: [
    { id: 'A', kind: 'group', label: 'A', orderIndex: 0, pageBreaks: null },
    { id: 'B', kind: 'group', label: 'B', orderIndex: 1, pageBreaks: null },
  ],
} as unknown as ExamRecord;

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
  stored.length = 0;
  saved.length = 0;
});
afterEach(cleanup);

describe('AssignVersionsDialog (#465)', () => {
  it('writes the version onto the rows as stored now, not the list read at open', async () => {
    const { component } = render(AssignVersionsDialog, {});
    await component.open(exam, [student('s1'), student('s2')]);
    // Another tab edited s1 and deleted s2 while the dialog was open.
    stored.push(student('s1', { email: 'new@x.de' }));
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: translate('versions.assign.apply', { count: 2 }) }));
    await vi.waitFor(() => expect(saved).toEqual([expect.objectContaining({ pseudonymHmac: 's1', versionId: 'A', email: 'new@x.de' })]));
  });
});
