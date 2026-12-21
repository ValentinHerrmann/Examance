import QRCode from 'qrcode';

/** A horizontal run of dark modules: row and first column from the top left, length in modules. */
export interface QrRun {
  row: number;
  col: number;
  length: number;
}

/** *text*'s QR code as runs of dark modules (one shape per run keeps vector output small); `size` is the module count per side, without a quiet zone. */
export function qrModuleRuns(text: string, ecLevel: 'M' | 'Q'): { size: number; runs: QrRun[] } {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: ecLevel });
  const size = modules.size;
  const runs: QrRun[] = [];
  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < size && modules.get(row, col)) col++;
      runs.push({ row, col: start, length: col - start });
    }
  }
  return { size, runs };
}
