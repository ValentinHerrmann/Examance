import { readBarcodesFromImageData, setZXingModuleOverrides } from 'zxing-wasm/reader';
import { errorMessage } from '#lib/utils/errorText';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

/** The Shape Detection API's reader; not in lib.dom yet. */
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => { detect(source: ImageData): Promise<{ rawValue: string }[]> };

export interface QrWorkerRequest {
  type: 'QR_DECODE';
  imageData: ImageData;
}

/** Every QR text on the page: a name sticker and, on multi-sheet exams, the page code (issue #220). */
export type QrWorkerResponse = { type: 'QR_CODES'; texts: string[] } | { type: 'ERROR'; message: string };

/** A page holds at most a sticker, the cover's printed code and the page code. */
const MAX_SYMBOLS = 4;

// Self-hosted: the library's default fetches the WASM from jsDelivr, which CSP connect-src blocks (no QR was ever read) and which would leak the user's IP.
setZXingModuleOverrides({
  locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? new URL(wasmUrl, self.location.href).href : prefix + path),
});

/** Throws when no reader could look at the page: a failed decoder must never read as "no code on this page" (issue #462). */
export async function decode(imageData: ImageData): Promise<string[]> {
  let wasmError: unknown = null;
  try {
    const results = await readBarcodesFromImageData(imageData, { formats: ['QRCode'], maxNumberOfSymbols: MAX_SYMBOLS });
    if (results.length > 0) return results.map((r) => r.text);
  } catch (wasmErr) {
    console.warn('ZXing-wasm decode error, trying BarcodeDetector fallback:', wasmErr);
    wasmError = wasmErr;
  }
  if ('BarcodeDetector' in self) {
    const detector = new (self as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector({ formats: ['qr_code'] });
    const barcodes: { rawValue: string }[] = await detector.detect(imageData);
    return barcodes.map((b) => b.rawValue);
  }
  if (wasmError) throw wasmError;
  return [];
}

self.onmessage = async (event: MessageEvent<QrWorkerRequest>) => {
  try {
    // An empty list is a page without a code; ERROR is kept for a reader that failed.
    const response: QrWorkerResponse = { type: 'QR_CODES', texts: await decode(event.data.imageData) };
    self.postMessage(response);
  } catch (err: unknown) {
    self.postMessage({ type: 'ERROR', message: errorMessage(err) || 'QR decoding error' });
  }
};
