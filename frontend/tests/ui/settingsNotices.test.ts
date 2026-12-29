// @vitest-environment jsdom
/** Regression: the settings page showed failed exports and language changes in a green success box at the top. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../src/lib/i18n';

const student = { examId: 'e', pseudonymHmac: 'abcdef0123456789', fallbackCode: 'K1' };
const exportStudentData = vi.fn();
const eraseStudent = vi.fn();
vi.mock('../../src/lib/gdpr/subjectAccess', () => ({ exportStudentData: () => exportStudentData(), toDownloadableJson: () => new Blob() }));
vi.mock('../../src/lib/gdpr/erasure', () => ({ eraseStudent: () => eraseStudent() }));
vi.mock('../../src/lib/utils/download', () => ({ downloadBlob: vi.fn() }));
vi.mock('../../src/lib/repositories/studentRepository', () => ({ studentRepository: { getAll: async () => [student] } }));
vi.mock('../../src/lib/repositories/examRepository', () => ({ examRepository: { getAll: async () => [{ id: 'e', title: 'Exam' }] } }));
vi.mock('../../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), awaitSessionReady: async () => {} }));
vi.mock('../../src/lib/stores/appDialogs', async (orig) => ({ ...(await orig<object>()), askConfirm: async () => true }));

const { default: StudentDataCard } = await import('../../src/lib/components/settings/StudentDataCard.svelte');

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('student data card', () => {
  const press = async (key: 'exportButton' | 'eraseButton') => fireEvent.click(await screen.findByRole('button', { name: translate(`admin.gdprErasureTable.${key}`) }));

  it('shows a failed export as an error in the card', async () => {
    exportStudentData.mockRejectedValue(new Error('offline'));
    const { container } = render(StudentDataCard);
    await press('exportButton');
    await waitFor(() => expect(container.querySelector('#gdpr [role="alert"]')?.textContent).toContain('offline'));
  });

  it('shows a finished export as a status, not as an error', async () => {
    exportStudentData.mockResolvedValue({ pseudonymHmac: student.pseudonymHmac });
    render(StudentDataCard);
    await press('exportButton');
    expect(await screen.findByText(translate('settings.status.exportDownloaded'))).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a failed deletion in the card and keeps the student', async () => {
    eraseStudent.mockRejectedValue(new Error('refused'));
    render(StudentDataCard);
    await press('eraseButton');
    expect((await screen.findByRole('alert')).textContent).toContain('refused');
    expect(screen.getByText('K1')).toBeTruthy();
  });
});
