import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { qrModuleRuns } from '#lib/qr/moduleRuns';

describe('qrModuleRuns', () => {
  it('covers exactly the dark modules', () => {
    const { modules } = QRCode.create('EX-123', { errorCorrectionLevel: 'Q' });
    const { size, runs } = qrModuleRuns('EX-123', 'Q');
    expect(size).toBe(modules.size);
    const dark = new Set(runs.flatMap((r) => Array.from({ length: r.length }, (_, i) => `${r.row}/${r.col + i}`)));
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) expect(dark.has(`${row}/${col}`)).toBe(!!modules.get(row, col));
  });
});
