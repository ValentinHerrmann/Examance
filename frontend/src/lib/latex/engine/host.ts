/** Host-neutral core of the LaTeX engine (issues #346, #361): boot, formats per preamble, sessions with checkpoints, passes, xdvipdfmx and drawn pages. The browser worker (`compiler.worker.ts`) and the agent bridge inject engine files, the TeX Live source, a format cache and a canvas. */
import { BIN_DIR, DEFAULT_MEMORY_BUDGET, TexEngine, type RunResult } from './engine';
import { LazyTree, TREE_ROOT, type TreeSource } from './tree';
import { documentLog, dumpSource, FORMAT_LINE_SHIFT, formatKey, splitPreamble, TEX_FLAGS, withFormat } from './format';
import { pdfInputs } from './pdfStep';
import { PageRenderer, type CanvasHost, type PreparedXdv } from './xdvRender/renderer';
import { compileLogForUser, describeCompileFailure, extractMissingGraphics, type CompileStep } from '../compileLog';
import templateFiles from './templateFiles.json';
import { sha256Hex } from '#lib/crypto/hex';
import { bytesEqual } from '#lib/utils/bytes';

const AUX_FILES = ['main.aux', 'main.toc', 'main.out'];
/** Same limit as the server (texrunner MAX_TEX_PASSES). */
const MAX_TEX_PASSES = 4;
const MAX_AUX_FILE_BYTES = 512 * 1024;
/** Approximate size of the three engine files, for the download progress. */
const ENGINE_BYTES = 13 * 2 ** 20;

export type EngineFileName = 'xetex.wasm' | 'xdvipdfmx.wasm' | 'icudt78l.dat';

/** Built formats by key; they hold template and package code only, never workspace data. */
export interface FormatCache {
  load(key: string): Promise<Uint8Array | null>;
  store(key: string, bytes: Uint8Array): Promise<void>;
}

export type DownloadEvent = { phase: 'download'; loaded: number; total: number } | { done: true };

export interface EngineHostOptions<B> {
  source: TreeSource;
  /** One engine file, uncompressed and already checked against the build's checksums (`inflateAndVerify`); `onBytes` reports downloaded bytes. */
  loadEngineFile: (name: EngineFileName, onBytes: (n: number) => void) => Promise<Uint8Array<ArrayBuffer>>;
  formatCache?: FormatCache | null;
  /** The xetex.wasm checksum (`SHA256SUMS`), part of every format key. */
  engineBuild: string;
  /** Per live session; defaults to the engine's `DEFAULT_MEMORY_BUDGET`. */
  memoryBudget?: number;
  /** Live sessions kept with checkpoints (least recently used dropped first). */
  maxSessions?: number;
  /** Draws pages before the PDF when a request asks for it; null keeps to the PDF. */
  canvas?: CanvasHost<B> | null;
  onDownload?: (event: DownloadEvent) => void;
  /** Whether `LazyTree` keeps TeX Live files in IndexedDB (ignored where there is none). */
  treeCache?: boolean;
}

export interface CompileRequest {
  id: number;
  latexSource: string;
  resources?: { filename: string; content: Uint8Array }[];
  seedAux?: { path: string; content: Uint8Array }[];
  session?: string;
  /** Draw each typeset page at `scale` device pixels per bp before the PDF (issue #352). */
  drawn?: { scale: number };
}

export interface DrawnPage<B> {
  page: number;
  drawable: boolean;
  bitmap: B | null;
  width: number;
  height: number;
}

export interface CompileEvents<B> {
  /** The engine is booted and the compile starts. */
  compiling?: () => void;
  page?: (page: DrawnPage<B>) => void;
  /** The page count after the last pass, so a pane drops pages the document no longer has. */
  pagesDone?: (count: number) => void;
}

/** Durations and counts only (never content), for the compile's console line and tests. */
export interface Timings {
  formatMs: number;
  format: 'none' | 'cached' | 'dumped';
  passes: { ms: number; from: 'start' | number }[];
  pdfMs: number;
  checkpoints?: number;
  mode?: string;
  checkpointMB?: number;
}

export type CompileAnswer =
  | {
      success: true;
      pdfBytes: Uint8Array;
      missingGraphics: string[];
      aux: { path: string; content: Uint8Array }[];
      synctex: Uint8Array | undefined;
      synctexLineShift: number;
      synctexColumns: true;
      provenance: Uint8Array | undefined;
      timings: Timings;
    }
  | { success: false; error: string; log: string; timings: Timings };

export interface EngineHost<B> {
  /** Boots once (engine files plus the template's TeX Live files); a failed boot is retried by the next call. */
  boot(): Promise<void>;
  /** The bundled LaTeX assets; `sty/x.sty` and `sty/x.tex` are also exposed flat (`\input x.tex`). */
  setAssets(files: { path: string; content: Uint8Array }[]): Promise<void>;
  /** A failed document is an answer; a throw is the engine failing (boot, download, crash): then call `dropSession`. */
  compile(req: CompileRequest, events?: CompileEvents<B>): Promise<CompileAnswer>;
  /** Drops a session, so its next compile starts clean. */
  dropSession(key: string): void;
}

/** The committed checksums of the uncompressed engine files (`SHA256SUMS`, written by build-engine.sh) by file name. */
export function parseEngineSums(text: string): Map<string, string> {
  return new Map(
    text
      .trim()
      .split('\n')
      .map((line) => line.split(/\s+/) as [string, string])
      .map(([sum, name]) => [name, sum]),
  );
}

/** Inflates a gzipped engine file (a host may already have inflated it) and checks it, so only the engine we built ever runs. */
export async function inflateAndVerify(name: string, raw: Uint8Array<ArrayBuffer>, sums: ReadonlyMap<string, string>): Promise<Uint8Array<ArrayBuffer>> {
  let bytes = raw;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  if ((await sha256Hex(bytes)) !== sums.get(name)) throw new Error(`LaTeX engine file ${name}: checksum mismatch`);
  return bytes;
}

interface Runtime {
  tree: LazyTree;
  xetex: WebAssembly.Module;
  xdvipdfmx: WebAssembly.Module;
  icu: Uint8Array;
}

interface Session {
  engine: TexEngine;
  ran: boolean;
  format: string | null;
  resources: Set<string>;
}

interface Drawing {
  collect: (page: number, xdv: Uint8Array) => void;
  afterPass: () => Promise<void>;
  /** The parsed XDV of the last pass that shipped pages (cleared when a pass ships none). */
  prepared: PreparedXdv | null;
}

const enc = new TextEncoder();
const dec = new TextDecoder();


/** Whether XeTeX refused the format file itself (written by another engine build, or corrupt). */
function formatRejected(last: RunResult): boolean {
  const log = dec.decode(last.outputs.get('/work/main.log') ?? new Uint8Array()) + last.stdout;
  return log.includes('Fatal format file error') || (log.includes('format file') && log.includes('was written by'));
}

/** The format key of a `/fmt/<key>.fmt` path. */
function formatName(path: string): string {
  return path.slice('/fmt/'.length, -'.fmt'.length);
}

/** Makes the run's changed aux files the next inputs; the earliest trace index they invalidate, or null when all settled. */
function feedAux(e: TexEngine, last: RunResult): number | null {
  let invalid: number | null = null;
  for (const name of AUX_FILES) {
    const out = last.outputs.get(`/work/${name}`);
    const prev = e.inputs.get(name);
    if (!out || (prev && bytesEqual(prev, out))) continue;
    const i = e.setInput(name, out);
    // A file the run never looked for still needs a pass when it is new (first compile).
    const at = i < 0 && !prev ? 0 : i;
    if (at >= 0) invalid = invalid === null ? at : Math.min(invalid, at);
  }
  return invalid;
}

export function createEngineHost<B>(opts: EngineHostOptions<B>): EngineHost<B> {
  const maxSessions = opts.maxSessions ?? 2;
  const memoryBudget = opts.memoryBudget ?? DEFAULT_MEMORY_BUDGET;
  const onDownload = opts.onDownload ?? (() => {});
  let runtime: Promise<Runtime> | null = null;
  let assets: { path: string; content: Uint8Array }[] = [];
  let assetsDigest = '';
  const failedFormats = new Set<string>();
  /** Live engines by cache slot (least recently used first); a compile without a slot gets a throwaway engine without checkpoints. */
  const sessions = new Map<string, Session>();
  let renderer: PageRenderer<B> | null = null;

  /** Engine files plus the template's TeX Live files, reported as one download for the loading dialog. */
  async function bootRuntime(): Promise<Runtime> {
    const tree = await LazyTree.open(opts.source, opts.treeCache ?? true);
    const template = (templateFiles as string[]).map((p) => `${TREE_ROOT}/${p}`);
    const total = ENGINE_BYTES + template.reduce((n, p) => n + Math.max(0, tree.size(p)), 0);
    let loaded = 0;
    const report = (n: number) => {
      loaded += n;
      onDownload({ phase: 'download', loaded: Math.min(loaded, total), total });
    };
    const fetchedBefore = tree.fetchedBytes;
    const [xetex, xdvipdfmx, icu] = await Promise.all([
      opts.loadEngineFile('xetex.wasm', report).then((b) => WebAssembly.compile(b)),
      opts.loadEngineFile('xdvipdfmx.wasm', report).then((b) => WebAssembly.compile(b)),
      opts.loadEngineFile('icudt78l.dat', report),
      tree.prefetch(template).then(() => report(tree.fetchedBytes - fetchedBefore)),
    ]);
    onDownload({ done: true });
    return { tree, xetex, xdvipdfmx, icu };
  }

  function boot(): Promise<Runtime> {
    runtime ??= bootRuntime().catch((err) => {
      runtime = null;
      onDownload({ done: true });
      throw err;
    });
    return runtime;
  }

  async function setAssets(files: { path: string; content: Uint8Array }[]): Promise<void> {
    assets = files.flatMap((file) =>
      file.path.startsWith('sty/') && /\.(sty|tex)$/.test(file.path) ? [file, { path: file.path.replace('sty/', ''), content: file.content }] : [file]
    );
    const parts = [...assets].sort((a, b) => (a.path < b.path ? -1 : 1)).flatMap((f) => [enc.encode(`${f.path}\0`), f.content]);
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    assetsDigest = await sha256Hex(all);
  }

  /** The format for `preamble` (built once, then from the format cache), or null when it cannot be built; the compile then runs without it, like on the server. */
  async function formatFor(rt: Runtime, preamble: string): Promise<string | null> {
    const key = await formatKey(rt.tree.version, opts.engineBuild, assetsDigest, preamble);
    const path = `/fmt/${key}.fmt`;
    if (rt.tree.cached(path)) return path;
    if (failedFormats.has(key)) return null;
    const stored = (await opts.formatCache?.load(key)) ?? null;
    if (stored) {
      dropUnusedFormats(rt, path);
      rt.tree.add(path, stored);
      return path;
    }
    const engine = new TexEngine({ module: rt.xetex, tree: rt.tree, icuData: rt.icu, format: null, incremental: false });
    for (const f of assets) engine.inputs.set(f.path, f.content);
    engine.inputs.set('fmt.tex', enc.encode(dumpSource(preamble)));
    const r = await engine.runFull([`${BIN_DIR}/xelatex`, '-ini', ...TEX_FLAGS, `-jobname=${key}`, '&xelatex', 'mylatexformat.ltx', 'fmt.tex']);
    const fmt = r.exitCode === 0 ? r.outputs.get(`/work/${key}.fmt`) : undefined;
    if (!fmt) {
      // A preamble the format cannot hold (a package loads a native font at load time) still compiles, just without the head start.
      failedFormats.add(key);
      return null;
    }
    dropUnusedFormats(rt, path);
    rt.tree.add(path, fmt);
    void opts.formatCache?.store(key, fmt);
    return path;
  }

  /** Each format is tens of MB: with a format cache to load them again, memory keeps only `keep` and those live sessions use (#470). */
  function dropUnusedFormats(rt: Runtime, keep: string): void {
    if (!opts.formatCache) return;
    const used = new Set([keep, ...[...sessions.values()].map((s) => s.format)]);
    for (const path of rt.tree.added('/fmt/')) if (!used.has(path)) rt.tree.remove(path);
  }

  function newSession(rt: Runtime, incremental: boolean, format: string | null): Session {
    const engine = new TexEngine({ module: rt.xetex, tree: rt.tree, icuData: rt.icu, format, incremental, memoryBudget });
    for (const f of assets) engine.inputs.set(f.path, f.content);
    return { engine, ran: false, format, resources: new Set() };
  }

  function sessionFor(rt: Runtime, key: string | undefined, format: string | null): Session {
    if (!key) return newSession(rt, false, format);
    const existing = sessions.get(key);
    sessions.delete(key);
    // A different format means a different preamble: the old checkpoints describe another document.
    const s = existing?.format === format ? existing : newSession(rt, true, format);
    sessions.set(key, s);
    while (sessions.size > maxSessions) sessions.delete(sessions.keys().next().value as string);
    return s;
  }

  /** The page renderer with its own engine instance for glyph outlines, which never typesets, so its fonts stay loaded between keystrokes. */
  function rendererFor(rt: Runtime, canvas: CanvasHost<B>): PageRenderer<B> {
    if (!renderer) {
      const fonts = new TexEngine({ module: rt.xetex, tree: rt.tree, icuData: rt.icu, format: null, incremental: false });
      renderer = new PageRenderer(rt.tree, (path, index, glyph, name) => fonts.glyphOutline(path, index, glyph, name), canvas);
    }
    return renderer;
  }

  /** Draws and reports the pages a TeX pass shipped (a later pass that ships a page again redraws it), and forgets them; the parsed XDV of the pass, or null when it shipped nothing. */
  async function drawPages(rt: Runtime, canvas: CanvasHost<B>, req: CompileRequest, shipped: Map<number, Uint8Array>, events: CompileEvents<B>): Promise<PreparedXdv | null> {
    const r = rendererFor(rt, canvas);
    const pages = [...shipped.keys()].sort((a, b) => a - b);
    // Every page's snapshot is a prefix of the pass's longest one, and a page reads only itself and earlier forms and colours: parse once.
    const longest = [...shipped.values()].reduce<Uint8Array | null>((a, b) => (!a || b.length > a.length ? b : a), null);
    shipped.clear();
    if (!longest) return null;
    try {
      const prepared = await r.prepare(longest);
      for (const page of pages) {
        const drawn = await r.render(prepared, page, req.drawn!.scale); // NOSONAR: pages draw one after another, in order
        const { width, height } = drawn.size;
        events.page?.({ page, drawable: drawn.drawable, bitmap: drawn.drawable ? drawn.image : null, width, height });
      }
      return prepared;
    } catch (err) {
      // Drawing only saves time: the PDF still shows every page.
      console.warn('[CompilerWorker] Drawing the pages failed', err);
      return null;
    }
  }

  /** What a compile that draws its pages hooks into the engine and its passes; null without a canvas (low-memory devices, Node). */
  function drawingFor(rt: Runtime, req: CompileRequest, events: CompileEvents<B>): Drawing | null {
    const canvas = opts.canvas;
    if (!req.drawn || !canvas) return null;
    const shipped = new Map<number, Uint8Array>();
    const d: Drawing = {
      collect: (page, xdv) => shipped.set(page, xdv),
      afterPass: async () => {
        d.prepared = await drawPages(rt, canvas, req, shipped, events);
      },
      prepared: null,
    };
    return d;
  }

  /** The page count after the last pass; from that pass's parse when it shipped pages (its last snapshot ends at the last page). */
  async function reportPageCount(rt: Runtime, last: RunResult, prepared: PreparedXdv | null, events: CompileEvents<B>): Promise<void> {
    const xdv = last.outputs.get('/work/main.xdv');
    if (!xdv || last.exitCode !== 0 || !opts.canvas) return;
    const count = prepared ? prepared.doc.pages.length : await rendererFor(rt, opts.canvas).parse(xdv).then((d) => d.pages.length).catch(() => null);
    if (count !== null) events.pagesDone?.(count);
  }

  /** Puts the document, its resources and (for a fresh session) the aux seeds in; the earliest trace index they invalidate, or -1. */
  function feedInputs(s: Session, req: CompileRequest, tex: string): number {
    const e = s.engine;
    let invalid = -1;
    const note = (i: number) => {
      if (i >= 0) invalid = invalid < 0 ? i : Math.min(invalid, i);
    };
    // Teacher resources go in flat and never over a bundled asset (lib/latex/resources.ts refuses such names at upload; this is the second line).
    const bundled = new Set(assets.map((a) => a.path));
    const now = new Set<string>();
    for (const r of req.resources ?? []) {
      if (bundled.has(r.filename)) continue;
      now.add(r.filename);
      note(e.setInput(r.filename, r.content));
    }
    for (const gone of s.resources) if (!now.has(gone)) note(e.deleteInput(gone));
    s.resources = now;
    if (!s.ran) for (const a of req.seedAux ?? []) if (AUX_FILES.includes(a.path)) e.setInput(a.path, a.content);
    note(e.setInput('main.tex', enc.encode(tex)));
    return invalid;
  }

  /** `afterPass` runs after each TeX pass that succeeded (drawn pages report the pages it shipped at once). */
  async function typeset(s: Session, req: CompileRequest, tex: string, args: string[], t: Timings, afterPass?: () => Promise<void>): Promise<RunResult> {
    const invalid = feedInputs(s, req, tex);
    // Nothing the last run read changed: resume from the last checkpoint and replay only the tail.
    const from = invalid < 0 ? Number.POSITIVE_INFINITY : invalid;
    let last = s.ran ? await s.engine.rerun(from) : await s.engine.runFull(args);
    s.ran = true;
    t.passes.push({ ms: last.ms, from: last.resumedFrom });
    if (last.exitCode === 0) await afterPass?.();
    for (let pass = 1; pass < MAX_TEX_PASSES && last.exitCode === 0; pass++) {
      const at = feedAux(s.engine, last);
      if (at === null) break;
      last = await s.engine.rerun(at); // NOSONAR: each pass reads the aux files of the one before
      t.passes.push({ ms: last.ms, from: last.resumedFrom });
      if (last.exitCode === 0) await afterPass?.(); // NOSONAR: as above
    }
    return last;
  }

  async function toPdf(rt: Runtime, s: Session, xdv: Uint8Array): Promise<{ pdf: Uint8Array | undefined; step: CompileStep }> {
    const engine = new TexEngine({ module: rt.xdvipdfmx, tree: rt.tree, icuData: rt.icu, format: null, incremental: false });
    for (const [name, bytes] of pdfInputs(s.engine.inputs, xdv)) engine.inputs.set(name, bytes);
    const cmd = [`${BIN_DIR}/xdvipdfmx`, '-q', '-E', '-o', 'main.pdf', 'main.xdv'];
    const r = await engine.runFull(cmd);
    return { pdf: r.exitCode === 0 ? r.outputs.get('/work/main.pdf') : undefined, step: { cmd: cmd.join(' '), stdout: r.stdout, exit_code: r.exitCode } };
  }

  /** The document as XeTeX reads it, with its preamble's format when it has one (the format time goes into `t`). */
  async function documentFor(rt: Runtime, req: CompileRequest, t: Timings, useFormat = true): Promise<{ format: string | null; tex: string; args: string[] }> {
    const t0 = performance.now();
    const parts = useFormat ? splitPreamble(req.latexSource) : null;
    const known = parts ? rt.tree.size(`/fmt/${await formatKey(rt.tree.version, opts.engineBuild, assetsDigest, parts[0])}.fmt`) >= 0 : false;
    const format = parts ? await formatFor(rt, parts[0]) : null;
    t.formatMs = performance.now() - t0;
    if (format) t.format = known ? 'cached' : 'dumped';
    const tex = format && parts ? withFormat(parts[0], parts[1]) : req.latexSource;
    return { format, tex, args: [`${BIN_DIR}/xelatex`, '-no-pdf', '-synctex=-1', ...TEX_FLAGS, `-fmt=${format ?? 'xelatex'}`, 'main.tex'] };
  }

  /** xdvipdfmx after a successful XeTeX run, then the answer: the PDF with aux files and missing figures, or the failure with its log. */
  async function finish(rt: Runtime, s: Session, last: RunResult, args: string[], t: Timings, synctexLineShift: number, tex: string): Promise<CompileAnswer> {
    // Error lines name the document's own lines, as the source map counts them.
    const log = documentLog(dec.decode(last.outputs.get('/work/main.log') ?? new Uint8Array()) || last.stdout, synctexLineShift, tex);
    const xetexStep: CompileStep = { cmd: args.join(' '), log, stdout: last.stdout, exit_code: last.exitCode };
    const xdv = last.outputs.get('/work/main.xdv');
    const st = s.engine.stats();
    t.checkpoints = st.checkpoints;
    t.mode = st.mode;
    t.checkpointMB = Math.round(st.checkpointBytes / 2 ** 20);
    const tp = performance.now();
    const pdf = xdv && last.exitCode === 0 ? await toPdf(rt, s, xdv) : null;
    t.pdfMs = performance.now() - tp;
    if (!pdf?.pdf) {
      const steps = [xetexStep, ...(pdf ? [pdf.step] : [])];
      const failure = { log: pdf?.step.stdout || log, logs: steps };
      return { success: false, error: describeCompileFailure(failure), log: compileLogForUser(failure), timings: t };
    }
    const aux = AUX_FILES.flatMap((name) => {
      const bytes = last.outputs.get(`/work/${name}`);
      return bytes && bytes.length <= MAX_AUX_FILE_BYTES ? [{ path: name, content: bytes }] : [];
    });
    // Click-to-source reads SyncTeX (issue #347); lines past the preamble are shifted by the format wrapper. Provenance holds glyph positions of every typeset word.
    const synctex = last.outputs.get('/work/main.synctex');
    const provenance = last.outputs.get('/work/main.prov');
    // synctexColumns: this engine stamps line and column on main.tex records (scripts/latex-engine/provenance).
    return { success: true, pdfBytes: pdf.pdf, missingGraphics: extractMissingGraphics(log), aux, synctex, synctexLineShift, synctexColumns: true, provenance, timings: t };
  }

  async function compile(req: CompileRequest, events: CompileEvents<B> = {}): Promise<CompileAnswer> {
    const rt = await boot();
    events.compiling?.();
    const t: Timings = { formatMs: 0, format: 'none', passes: [], pdfMs: 0 };
    let { format, tex, args } = await documentFor(rt, req, t);
    let s = sessionFor(rt, req.session, format);
    let drawing = drawingFor(rt, req, events);
    s.engine.onPage = drawing?.collect;
    let last = await typeset(s, req, tex, args, t, drawing?.afterPass);
    // A stale seed (a macro the document no longer defines) must not fail the compile: retry once from scratch, as the server does.
    if (last.exitCode !== 0 && (req.seedAux ?? []).length > 0) {
      if (req.session) sessions.delete(req.session);
      s = sessionFor(rt, req.session, format);
      // Pages the failed run shipped are never reported.
      drawing = drawingFor(rt, req, events);
      s.engine.onPage = drawing?.collect;
      last = await typeset(s, { ...req, seedAux: [] }, tex, args, t, drawing?.afterPass);
    }
    // A format the engine cannot load is no document error: drop it for this runtime and compile once without it (#470).
    if (last.exitCode !== 0 && format && formatRejected(last)) {
      failedFormats.add(formatName(format));
      rt.tree.remove(format);
      if (req.session) sessions.delete(req.session);
      ({ format, tex, args } = await documentFor(rt, req, t, false));
      s = sessionFor(rt, req.session, format);
      drawing = drawingFor(rt, req, events);
      s.engine.onPage = drawing?.collect;
      last = await typeset(s, { ...req, seedAux: [] }, tex, args, t, drawing?.afterPass);
    }
    s.engine.onPage = undefined;
    if (drawing) await reportPageCount(rt, last, drawing.prepared, events);
    return finish(rt, s, last, args, t, format ? FORMAT_LINE_SHIFT : 0, tex);
  }

  return {
    boot: () => boot().then(() => undefined),
    setAssets,
    compile,
    dropSession: (key) => {
      sessions.delete(key);
    },
  };
}
