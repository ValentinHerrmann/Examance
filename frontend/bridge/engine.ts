/** The browser's LaTeX engine (`lib/latex/engine/host.ts`, issue #346) under Node: engine files from the frontend checked against the checksums of this build, TeX Live and the bundled assets from the API, all cached on disk, so the bridge compiles exactly like the app. */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createEngineHost, inflateAndVerify, parseEngineSums, type CompileAnswer, type EngineFileName, type EngineHost, type FormatCache } from '#lib/latex/engine/host';
import type { TreeManifest, TreeSource } from '#lib/latex/engine/tree';
import { sha256Hex } from '#lib/crypto/hex';
import type { Api } from './api';
import type { BridgeConfig } from './config';
import { readCached, within, writeCached } from './cache';

const ENGINE_SUMS = parseEngineSums(__ENGINE_SUMS__);

type AssetIndex = { files: { path: string; sha256: string }[] };

export interface EngineFile {
  filename: string;
  content: Uint8Array;
}

/** Engine files: the inflated, checked copy from the cache, re-checked on every start, else downloaded. */
function engineLoader(config: BridgeConfig) {
  const dir = path.join(config.cacheDir, 'engine');
  return async (name: EngineFileName, onBytes: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> => {
    const file = within(dir, name);
    const cached = await readCached(file);
    if (cached && (await sha256Hex(cached)) === ENGINE_SUMS.get(name)) return new Uint8Array(cached);
    const res = await fetch(`${config.frontendUrl}/core/latex-engine/${name}.gz`);
    if (!res.ok) throw new Error(`LaTeX engine file ${name}: HTTP ${res.status}`);
    const raw = new Uint8Array(await res.arrayBuffer());
    onBytes(raw.length);
    const bytes = await inflateAndVerify(name, raw, ENGINE_SUMS);
    await writeCached(file, bytes);
    return bytes;
  };
}

/** TeX Live through `/texlive/*`, cached per manifest version (a new server image changes it). */
function treeSource(api: Api, config: BridgeConfig): TreeSource {
  const dir = path.join(config.cacheDir, 'texlive');
  return {
    manifest: () => api.get<TreeManifest>('/texlive/index.json'),
    async file(rel, version) {
      const file = within(path.join(dir, version.replaceAll(/[^\w.-]/g, '_')), rel);
      const cached = await readCached(file);
      if (cached) return cached;
      const { bytes } = await api.bytes(`/texlive/${rel.split('/').map(encodeURIComponent).join('/')}`, { v: version });
      await writeCached(file, bytes);
      return bytes;
    },
  };
}

/** Formats per template preamble; they hold template and package code only (`FormatCache`). */
function formatCache(config: BridgeConfig): FormatCache {
  const dir = path.join(config.cacheDir, 'formats');
  const fileOf = (key: string) => within(dir, `${key.replaceAll(/[^\w.-]/g, '_')}.fmt`);
  return { load: (key) => readCached(fileOf(key)), store: (key, bytes) => writeCached(fileOf(key), bytes) };
}

/** The bundled LaTeX assets (`backend/latex-assets`), each checked against the server's index. */
async function loadAssets(api: Api): Promise<{ path: string; content: Uint8Array }[]> {
  const { files } = await api.get<AssetIndex>('/latex-assets/index.json');
  const out: { path: string; content: Uint8Array }[] = [];
  for (const f of files) {
    const { bytes } = await api.bytes(`/latex-assets/${f.path.split('/').map(encodeURIComponent).join('/')}`); // NOSONAR: one asset at a time keeps the request rate low
    if (createHash('sha256').update(bytes).digest('hex') !== f.sha256) throw new Error(`LaTeX asset '${f.path}' does not match the server manifest.`);
    out.push({ path: f.path, content: bytes });
  }
  return out;
}

export class LocalEngine {
  private host: EngineHost<never> | null = null;
  private ready: Promise<EngineHost<never>> | null = null;
  private nextId = 1;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly api: Api,
    private readonly config: BridgeConfig,
  ) {}

  private start(): Promise<EngineHost<never>> {
    this.ready ??= (async () => {
      const host = createEngineHost<never>({
        source: treeSource(this.api, this.config),
        loadEngineFile: engineLoader(this.config),
        formatCache: formatCache(this.config),
        engineBuild: ENGINE_SUMS.get('xetex.wasm') ?? '',
        canvas: null,
        treeCache: false,
      });
      await host.setAssets(await loadAssets(this.api));
      await host.boot();
      this.host = host;
      return host;
    })().catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  /** A failed document is an answer; a throw means the engine itself failed (download, boot, crash). One compile at a time, like the browser worker: a parallel one could drop a format a running compile still reads (#470). */
  compile(latexSource: string, resources: EngineFile[], session: string): Promise<CompileAnswer> {
    const run = this.queue.then(() => this.compileNow(latexSource, resources, session));
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async compileNow(latexSource: string, resources: EngineFile[], session: string): Promise<CompileAnswer> {
    const host = await this.start();
    try {
      return await host.compile({ id: this.nextId++, latexSource, resources, session });
    } catch (err) {
      host.dropSession(session);
      throw err;
    }
  }
}
