/** Checkpoint page bookkeeping of the LaTeX engine (`engine.ts`): a fast page hash and sparse XOR deltas between checkpoints. */

/** WebAssembly page size. */
export const PAGE = 4096;

/** SIMD page hasher importing the engine's memory (source: pageHash.wat); about 5x faster than hashing in JS. */
const PAGE_HASH_WASM = 'AGFzbQEAAAABBgFgAX8BfwIPAQNlbnYGbWVtb3J5AgAAAwIBAAcIAQRoYXNoAAAK6AEB5QECAn8FeyAAQQx0IQEgAUGAIGohAv0MkwEAAZMBAAGTAQABkwEAASEH/QzFnRyBxZ0cgcWdHIHFnRyBIQMgAyEEIAMhBSADIQYDQCADIAH9AAQA/VEgB/21ASEDIAQgAf0ABBD9USAH/bUBIQQgBSAB/QAEIP1RIAf9tQEhBSAGIAH9AAQw/VEgB/21ASEGIAFBwABqIgEgAkkNAAsgAyAE/VEgB/21ASAF/VEgB/21ASAG/VEgB/21ASEDIAP9GwAgA/0bAXNBk4OACGwgA/0bAnNBk4OACGwgA/0bA3NBk4OACGwL';
let pageHashModule: WebAssembly.Module | null = null;
let zeroHash = 0;

export function pageHasher(memory: WebAssembly.Memory): (page: number) => number {
  if (!pageHashModule) {
    pageHashModule = new WebAssembly.Module(Uint8Array.from(atob(PAGE_HASH_WASM), (c) => c.codePointAt(0) ?? 0));
    const probe = new WebAssembly.Instance(pageHashModule, { env: { memory: new WebAssembly.Memory({ initial: 1 }) } });
    zeroHash = (probe.exports.hash as (p: number) => number)(0);
  }
  const inst = new WebAssembly.Instance(pageHashModule, { env: { memory } });
  return inst.exports.hash as (page: number) => number;
}

/** The hash of an all-zero page, known once the first hasher was made. */
export const zeroPageHash = (): number => zeroHash;

/** Scratch for encodeXor: a page's worst case is one run of all words plus its two header words. */
const XOR_SCRATCH = new Uint32Array((PAGE >> 2) + 2);
const XOR_WORDS = new Int32Array(PAGE >> 2);
const ZERO_WORDS = new Int32Array(PAGE >> 2);

/** A page's XOR against `prev` (zero when null) as runs: [start, length, words…]…, word offsets within the page. */
export function encodeXor(words: Int32Array, o: number, prev: Int32Array | null): Uint32Array {
  const base = prev ?? ZERO_WORDS;
  for (let i = 0; i < XOR_WORDS.length; i++) XOR_WORDS[i] = words[o + i] ^ base[i];
  return encodeRuns(XOR_WORDS);
}

function encodeRuns(x: Int32Array): Uint32Array {
  const n = x.length;
  let w = 0;
  for (let i = 0; i < n; ) {
    if (x[i] === 0) {
      i++;
      continue;
    }
    let end = i;
    while (end < n && x[end] !== 0) end++;
    // Scattered changes would need more header words than the page has: then the whole page goes as one run.
    if (w + 2 + (end - i) > XOR_SCRATCH.length) return fullRun(x);
    XOR_SCRATCH[w++] = i;
    XOR_SCRATCH[w++] = end - i;
    for (; i < end; i++) XOR_SCRATCH[w++] = x[i];
  }
  return XOR_SCRATCH.slice(0, w);
}

function fullRun(x: Int32Array): Uint32Array {
  const out = new Uint32Array(x.length + 2);
  out[1] = x.length;
  out.set(x, 2);
  return out;
}

export function applyXor(words: Int32Array, o: number, delta: Uint32Array): void {
  for (let k = 0; k < delta.length; ) {
    const start = delta[k];
    const len = delta[k + 1];
    for (let i = 0; i < len; i++) words[o + start + i] ^= delta[k + 2 + i];
    k += 2 + len;
  }
}

/** The single delta that applying `a` then `b` amounts to. */
export function combineXor(a: Uint32Array, b: Uint32Array): Uint32Array {
  const page = new Int32Array(PAGE >> 2);
  applyXor(page, 0, a);
  applyXor(page, 0, b);
  return encodeXor(page, 0, null);
}
