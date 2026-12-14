// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate, type TranslationKey } from '../../src/lib/i18n';
import type { ExamRecord } from '../../src/lib/db/schema';

const saveExamEncrypted = vi.fn(async (_exam: ExamRecord, _key: unknown) => {});
const deleteLocalCascade = vi.fn(async () => {});
vi.mock('../../src/lib/db/dbEncryption', () => ({
  saveExamEncrypted: (exam: ExamRecord, key: unknown) => saveExamEncrypted(exam, key),
}));
vi.mock('../../src/lib/repositories/examRepository', () => ({ examRepository: { deleteLocalCascade } }));

const { default: RetentionModal } = await import('../../src/lib/components/dashboard/RetentionModal.svelte');

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const exam = { id: 'e1', title: 'Schulaufgabe 1', retentionUntil: '2020-01-01' } as ExamRecord;
const expiredExam = { exam, check: { isExpired: true, expiresAt: '2020-01-01', daysRemaining: -10 } };
const button = (key: TranslationKey) => screen.getByRole('button', { name: translate(key) });

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('RetentionModal (#449)', () => {
  it('hands "Delete data" to the delete dialog instead of wiping only the browser copy', async () => {
    const onDelete = vi.fn();
    render(RetentionModal, { expiredExam, onExtended: vi.fn(), onDelete });
    await settle();
    await fireEvent.click(button('dashboard.retentionModal.deleteData'));
    expect(onDelete).toHaveBeenCalledWith(exam);
    expect(deleteLocalCascade).not.toHaveBeenCalled();
  });

  it('saves an extended copy and leaves the listed record untouched', async () => {
    const onExtended = vi.fn();
    render(RetentionModal, { expiredExam, onExtended, onDelete: vi.fn() });
    await settle();
    await fireEvent.click(button('dashboard.retentionModal.extendRetention'));
    await settle();
    const saved = saveExamEncrypted.mock.calls[0][0];
    expect(saved).not.toBe(exam);
    expect(saved.retentionUntil! > '2020-01-01').toBe(true);
    expect(exam.retentionUntil).toBe('2020-01-01');
    expect(onExtended).toHaveBeenCalledTimes(1);
  });

  it('shows an error when the extension cannot be saved', async () => {
    saveExamEncrypted.mockRejectedValueOnce(new Error('offline'));
    const onExtended = vi.fn();
    render(RetentionModal, { expiredExam, onExtended, onDelete: vi.fn() });
    await settle();
    await fireEvent.click(button('dashboard.retentionModal.extendRetention'));
    await settle();
    expect(screen.getByText(translate('dashboard.retentionModal.extendFailed', { message: 'offline' }))).toBeTruthy();
    expect(onExtended).not.toHaveBeenCalled();
  });
});
