/** The LaTeX engine's open files and written outputs (`engine.ts`): records, writes and copies for checkpoints. */

/** A file the engine wrote; `frozen` is the length a checkpoint holds, writes below it copy the buffer first. */
export interface OutFile {
  data: Uint8Array;
  len: number;
  frozen: number;
}
export interface Fd {
  path: string;
  kind: 'tree' | 'input' | 'output' | 'dir';
  /** Null for a tree file not fetched yet: the first read unwinds and waits for it. */
  data: Uint8Array | null;
  out: OutFile | null;
  pos: number;
  size: number;
}

export function writeOut(f: Fd, bytes: Uint8Array): void {
  const out = f.out!;
  if (f.pos < out.frozen) {
    // A checkpoint still points at these bytes: write into a copy (f.out stays the same record, so other fds see it).
    out.data = out.data.slice();
    out.frozen = 0;
  }
  const end = f.pos + bytes.length;
  if (end > out.data.length) {
    const grown = new Uint8Array(Math.max(end, out.data.length * 2));
    grown.set(out.data.subarray(0, out.len));
    out.data = grown;
  }
  out.data.set(bytes, f.pos);
  f.pos = end;
  out.len = Math.max(out.len, end);
}

/** Copies fds and output records together, so a copied fd points at the copied record of its file. */
export function cloneState(fds: Map<number, Fd>, outputs: Map<string, OutFile>): { fds: Map<number, Fd>; outputs: Map<string, OutFile> } {
  const remap = new Map<OutFile, OutFile>();
  const copyOut = (f: OutFile) => remap.get(f) ?? remap.set(f, { ...f }).get(f)!;
  const outs = new Map([...outputs].map(([k, f]) => [k, copyOut(f)]));
  return { fds: new Map([...fds].map(([k, f]) => [k, { ...f, out: f.out ? copyOut(f.out) : null }])), outputs: outs };
}

/** End of the line starting at `pos` (after its newline), or the end of the file. */
export function lineEnd(src: Uint8Array, pos: number): number {
  const nl = src.indexOf(10, pos);
  return nl < 0 ? src.length : nl + 1;
}

/** An absolute path without `.`, `..` or empty parts. */
export function normalize(p: string): string {
  const out: string[] = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}
