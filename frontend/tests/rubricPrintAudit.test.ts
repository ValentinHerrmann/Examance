// A printed criterion sheet with students' results is audit-logged before it is saved (E4).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const log = vi.hoisted(() => vi.fn(async () => 'id'));
const download = vi.hoisted(() => vi.fn());
vi.mock('../src/lib/gdpr/exportAudit', () => ({ logExportAction: log }));
vi.mock('../src/lib/utils/download', () => ({ downloadBlob: download }));
vi.mock('../src/lib/gradebook/rubricPdf', () => ({ renderRubricPdf: async () => new Uint8Array([1]) }));
vi.mock('../src/lib/gradebook/schedulePdf', () => ({ renderSchedulePdf: async () => new Uint8Array([1]) }));

import { downloadRubricPdf } from '../src/lib/gradebook/rubricPrint';

const sheet = { title: 'Sheet', content: { mode: 'points', grades: [] } } as never;

describe('downloadRubricPdf audit', () => {
  beforeEach(() => vi.clearAllMocks());

  it('logs the export of filled sheets before saving', async () => {
    await downloadRubricPdf([sheet], 'Sheet', { targetId: 'course1', key: null });
    expect(log).toHaveBeenCalledWith('course1', 'PDF', null, 'Criterion sheet export');
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('does not log a blank sheet', async () => {
    await downloadRubricPdf([sheet], 'Sheet');
    expect(log).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledTimes(1);
  });
});
