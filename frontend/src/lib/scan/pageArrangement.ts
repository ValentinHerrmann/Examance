/** Rearranging a stored scan's pages by hand (issue #381, docs/dev/multi_sheet_exams.md) and merging two scans: slots 1..N hold a scanned page or a placeholder, loose pages follow. Pure; no move or merge ever drops a scanned page. */

/** A slot's content: a scanned page (0-based index in the stored PDF) or the placeholder for printed page *page*. */
export type ArrangedPage = { kind: 'scan'; source: number } | { kind: 'missing'; page: number };

export interface Arrangement {
  /** Slot i (0-based) stands for printed page i + 1. */
  slots: ArrangedPage[];
  /** Scanned pages after the slots, in order. */
  tail: number[];
}

/** The number of page slots: the template's page count, at least the highest placeholder's page; without either every page is a slot. */
export function slotCountOf(templatePages: number, placeholders: readonly (number | null)[]): number {
  const highest = Math.max(0, ...placeholders.map((p) => p ?? 0));
  const slots = Math.max(templatePages, highest);
  return slots > 0 ? slots : placeholders.length;
}

/** The stored scan as slots and tail; *placeholders* holds each stored page's placeholder number or null for a scanned page. */
export function arrangementOf(placeholders: readonly (number | null)[], slotCount: number): Arrangement {
  const slots: ArrangedPage[] = [];
  const tail: number[] = [];
  placeholders.forEach((missing, source) => {
    if (source >= slotCount) {
      // A placeholder past the slots would only happen in a damaged scan; scanned pages there are loose.
      if (missing === null) tail.push(source);
      return;
    }
    slots.push(missing === null ? { kind: 'scan', source } : { kind: 'missing', page: missing });
  });
  // A scan shorter than its template: the slots it never had are missing.
  while (slots.length < slotCount) slots.push({ kind: 'missing', page: slots.length + 1 });
  return { slots, tail };
}

/** Puts scanned page *source* into slot *slot* (0-based). A placeholder there vanishes; a scanned page there swaps with a slotted page or goes to the end of the loose pages. The moved page's old slot gets a placeholder when nothing takes it. */
export function movePage(arr: Arrangement, source: number, slot: number): Arrangement {
  if (slot < 0 || slot >= arr.slots.length) return arr;
  const from = arr.slots.findIndex((s) => s.kind === 'scan' && s.source === source);
  const inTail = arr.tail.includes(source);
  if (from < 0 && !inTail) return arr;
  if (from === slot) return arr;
  const slots = [...arr.slots];
  let tail = arr.tail.filter((s) => s !== source);
  const target = slots[slot];
  slots[slot] = { kind: 'scan', source };
  if (from >= 0) slots[from] = target.kind === 'scan' ? target : { kind: 'missing', page: from + 1 };
  else if (target.kind === 'scan') tail = [...tail, target.source];
  return { slots, tail };
}

/** The pages in their new order: slots, then loose pages. */
export function orderOf(arr: Arrangement): ArrangedPage[] {
  return [...arr.slots, ...arr.tail.map((source): ArrangedPage => ({ kind: 'scan', source }))];
}

/** True when *arr* puts every page where *initial* has it (nothing to apply). */
export function sameArrangement(arr: Arrangement, initial: Arrangement): boolean {
  const a = orderOf(arr);
  const b = orderOf(initial);
  const key = (p: ArrangedPage) => (p.kind === 'scan' ? `s${p.source}` : `m${p.page}`);
  return a.length === b.length && a.every((p, i) => key(p) === key(b[i]));
}

/** The scanned page indices of *arr*, sorted: equal to the stored scan's before and after any move. */
export function scannedSources(arr: Arrangement): number[] {
  return orderOf(arr)
    .flatMap((p) => (p.kind === 'scan' ? [p.source] : []))
    .sort((a, b) => a - b);
}

/** Printed page numbers still missing. */
export function missingPagesOf(arr: Arrangement): number[] {
  return arr.slots.flatMap((s) => (s.kind === 'missing' ? [s.page] : []));
}

/** One page of a merged scan: a page of the target (kept in place) or of the source, by 0-based index in its stored PDF. */
export type MergedPage = { from: 'target' | 'source'; index: number };

export interface MergePlan {
  pages: MergedPage[];
  /** Printed pages whose placeholder in the target a source page fills. */
  filled: number[];
  /** Source pages added after the target's pages. */
  appended: number;
}

/** Merging scan *source* into scan *target* (each given as its pages' placeholder numbers, null for a scanned page): the source page in slot i (printed page i + 1) fills the target's placeholder for that page wherever it sits, every other scanned source page follows the target's pages, source placeholders go. Target pages never move, so its marks stay on their pages. A source without slots (no placeholder and shorter than the exam, e.g. a split-off tail) only appends. */
export function mergePlan(target: readonly (number | null)[], source: readonly (number | null)[], slotCount: number): MergePlan {
  const slotted = source.length >= slotCount || source.some((p) => p !== null);
  // Target index -> source index; matched by printed page number, since a split-off part keeps its placeholders off their slot positions.
  const fills = new Map<number, number>();
  const taken = new Set<number>();
  target.forEach((missing, t) => {
    const i = missing === null ? -1 : missing - 1;
    if (!slotted || i < 0 || i >= slotCount || source[i] !== null || taken.has(i)) return;
    fills.set(t, i);
    taken.add(i);
  });
  const pages = target.map((_, i): MergedPage => (fills.has(i) ? { from: 'source', index: fills.get(i)! } : { from: 'target', index: i }));
  const rest = source.flatMap((missing, i): MergedPage[] => (missing === null && !taken.has(i) ? [{ from: 'source', index: i }] : []));
  return { pages: [...pages, ...rest], filled: [...fills.keys()].map((i) => target[i] as number), appended: rest.length };
}
