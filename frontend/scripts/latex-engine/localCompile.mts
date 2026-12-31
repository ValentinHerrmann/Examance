// One-shot compiles with the browser engine under Node, on the local TeX Live (TEXLIVE_ROOT) and the bundled assets; ENGINE: an unpacked engine dir instead of the committed one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TexEngine } from '../../src/lib/latex/engine/engine';
import { LazyTree, type TreeSource } from '../../src/lib/latex/engine/tree';
import { unpackEngine } from './localEngine.mts';
import { assetInputs, localSource } from './localTree.mts';

export interface LocalCompile {
  xdv: Uint8Array;
  pdf: Uint8Array;
  /** TeX's error lines ("! ..."): it goes on after an error, so a PDF alone does not mean the document is fine. */
  errors: string[];
}

export async function openLocalCompiler(source: TreeSource = localSource()) {
  const engineDir = process.env.ENGINE ?? unpackEngine(fs.mkdtempSync(path.join(os.tmpdir(), 'examance-engine-')));
  const tree = await LazyTree.open(source, false);
  const xetex = await WebAssembly.compile(fs.readFileSync(path.join(engineDir, 'xetex.wasm')));
  const xdvipdfmx = await WebAssembly.compile(fs.readFileSync(path.join(engineDir, 'xdvipdfmx.wasm')));
  const icuData = new Uint8Array(fs.readFileSync(path.join(engineDir, 'icudt78l.dat')));

  async function compile(tex: string): Promise<LocalCompile> {
    const e = new TexEngine({ module: xetex, tree, icuData, format: 'xelatex', incremental: false });
    for (const [rel, bytes] of assetInputs()) e.inputs.set(rel, bytes);
    e.setInput('main.tex', new TextEncoder().encode(tex));
    const args = ['/opt/texlive/bin/x86_64-linux/xelatex', '-no-pdf', '-interaction=nonstopmode', '-fmt=xelatex', 'main.tex'];
    let r = await e.runFull(args);
    // Second pass for references, as the app's compile does.
    if (r.outputs.has('/work/main.aux')) {
      e.setInput('main.aux', r.outputs.get('/work/main.aux')!);
      r = await e.runFull(args);
    }
    const xdv = r.outputs.get('/work/main.xdv');
    if (!xdv) throw new Error(r.stdout.slice(-2000));
    const p = new TexEngine({ module: xdvipdfmx, tree, icuData, format: null, incremental: false });
    p.inputs.set('main.xdv', xdv);
    const pr = await p.runFull(['/opt/texlive/bin/x86_64-linux/xdvipdfmx', '-q', '-E', '-o', 'main.pdf', 'main.xdv']);
    const pdf = pr.outputs.get('/work/main.pdf');
    if (!pdf) throw new Error(pr.stdout.slice(-2000));
    return { xdv, pdf, errors: r.stdout.split('\n').filter((line) => line.startsWith('! ')) };
  }

  return { tree, xetex, icuData, compile };
}
