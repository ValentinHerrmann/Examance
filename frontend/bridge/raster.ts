/** Scan pages as pixels for the ink check (issue #361, docs/dev/agent_bridge.md): PDFium (WASM) from `/agent/pdfium.wasm.gz`, checked against this build's checksum and cached on disk, so the connector needs no native module. */
import path from 'node:path';
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import { inflateAndVerify } from '#lib/latex/engine/host';
import { readCached, within, writeCached } from './cache';
import { sha256Hex } from '#lib/crypto/hex';
import type { BridgeConfig } from './config';

/** FPDFBitmap_BGRA, and FPDF_REVERSE_BYTE_ORDER so the buffer comes out as RGBA. */
const BGRA = 4;
const REVERSE_BYTE_ORDER = 0x10;

export interface Raster {
  width: number;
  height: number;
  /** RGBA, row by row. */
  rgba: Uint8Array;
}

let engine: Promise<WrappedPdfiumModule> | undefined;

async function wasmBytes(config: BridgeConfig): Promise<Uint8Array<ArrayBuffer>> {
  const file = within(path.join(config.cacheDir, 'pdfium'), 'pdfium.wasm');
  const cached = await readCached(file);
  if (cached && (await sha256Hex(cached)) === __PDFIUM_SHA256__) return new Uint8Array(cached);
  const res = await fetch(`${config.frontendUrl}/agent/pdfium.wasm.gz`);
  if (!res.ok) throw new Error(`PDF renderer: HTTP ${res.status}`);
  // Read only here: tests import this module without the build's defines.
  const bytes = await inflateAndVerify('pdfium.wasm', new Uint8Array(await res.arrayBuffer()), new Map([['pdfium.wasm', __PDFIUM_SHA256__]]));
  await writeCached(file, bytes);
  return bytes;
}

function pdfium(config: BridgeConfig): Promise<WrappedPdfiumModule> {
  engine ??= wasmBytes(config)
    .then((bytes) => init({ wasmBinary: bytes.slice().buffer }))
    .then((m) => {
      m.FPDF_InitLibrary();
      return m;
    })
    .catch((err: unknown) => {
      engine = undefined;
      throw err;
    });
  return engine;
}

/** Renders the given pages (1-based) of a PDF at the given pixel sizes, white behind; the page's own rotation applies. */
export async function renderPages(config: BridgeConfig, pdf: Uint8Array, pages: ReadonlyMap<number, { width: number; height: number }>): Promise<Map<number, Raster>> {
  const m = await pdfium(config);
  const heap = m.pdfium as unknown as { HEAPU8: Uint8Array; wasmExports: { malloc(n: number): number; free(p: number): void } };
  const ptr = heap.wasmExports.malloc(pdf.length);
  if (!ptr) throw new Error('PDF renderer: out of memory for the scan');
  heap.HEAPU8.set(pdf, ptr);
  const doc = m.FPDF_LoadMemDocument(ptr, pdf.length, '');
  const out = new Map<number, Raster>();
  try {
    if (!doc) throw new Error('PDF renderer: the scan could not be opened');
    for (const [number, size] of pages) {
      const page = m.FPDF_LoadPage(doc, number - 1);
      if (!page) continue;
      const width = Math.max(1, Math.round(size.width));
      const height = Math.max(1, Math.round(size.height));
      const bitmap = m.FPDFBitmap_CreateEx(width, height, BGRA, 0, 0);
      if (!bitmap) {
        m.FPDF_ClosePage(page);
        throw new Error(`PDF renderer: out of memory for page ${number}`);
      }
      try {
        m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
        m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, REVERSE_BYTE_ORDER);
        const buf = m.FPDFBitmap_GetBuffer(bitmap);
        out.set(number, { width, height, rgba: heap.HEAPU8.slice(buf, buf + width * height * 4) });
      } finally {
        m.FPDFBitmap_Destroy(bitmap);
        m.FPDF_ClosePage(page);
      }
    }
  } finally {
    if (doc) m.FPDF_CloseDocument(doc);
    heap.wasmExports.free(ptr);
  }
  return out;
}
