/** Pure: an exam's order, versions, MC blocks and page breaks by key (issue #251), from an exam payload or an exam proposal's structure, and the side-by-side outline of two of them. */

export interface StructureVersion {
  key: string;
  label: string;
  orderIndex: number;
  /** Exercise or MC-group keys that start a new page. */
  pageBreaks: string[];
}

export interface StructureGroup {
  key: string;
  versionKey: string;
  title: string;
  orderIndex: number;
}

export interface StructureLink {
  exerciseKey: string;
  orderIndex: number;
  /** Null places the link in the first version. */
  versionKey: string | null;
  groupKey: string | null;
  subIndex: number | null;
}

/** One exercise as the outline names it: variant, version and points tell same-named exercises apart. */
export interface StructureExercise {
  name: string;
  latex: string;
  variant?: string | null;
  version?: number | null;
  points?: number | null;
}

/** What the outline compares, keyed so both sides agree (the original's exercise ids, `p:<part id>` for a proposal's additions). */
export interface ExamStructureView {
  versions: StructureVersion[];
  groups: StructureGroup[];
  links: StructureLink[];
  /** Name, LaTeX, variant, version and points by exercise key. */
  exercises: Record<string, StructureExercise>;
}

/** Ids and labels as text; anything else (null, objects) as empty. */
function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

/** An exam proposal's stored structure (`ExamStructure.to_json`); names come from the caller. */
export function structureFromJson(raw: any, exercises: Record<string, StructureExercise> = {}): ExamStructureView {
  return {
    versions: (raw?.versions ?? []).map((v: any) => ({ key: str(v.key), label: str(v.label), orderIndex: Number(v.order_index ?? 0), pageBreaks: (v.page_breaks ?? []).map(str) })),
    groups: (raw?.groups ?? []).map((g: any) => ({ key: str(g.key), versionKey: str(g.version_key), title: str(g.title), orderIndex: Number(g.order_index ?? 0) })),
    links: (raw?.links ?? []).map((l: any) => ({
      exerciseKey: str(l.exercise_key),
      orderIndex: Number(l.order_index ?? 0),
      versionKey: l.version_key ? str(l.version_key) : null,
      groupKey: l.group_key ? str(l.group_key) : null,
      subIndex: l.sub_index ?? null,
    })),
    exercises,
  };
}

/** An exam payload (`GET /exams/{id}`, a shared exam, a merge preview); `keyOf` renames exercise ids (a fork's rows to its parent's ids). */
export function structureFromExam(raw: any, keyOf: (id: string) => string = (id) => id): ExamStructureView {
  const exerciseIds = new Set<string>((raw?.exercises ?? []).map((e: any) => str(e.id)));
  const key = (id: string) => (exerciseIds.has(id) ? keyOf(id) : id);
  const exercises: Record<string, StructureExercise> = {};
  for (const e of raw?.exercises ?? []) {
    exercises[keyOf(str(e.id))] = { name: str(e.name), latex: str(e.latex_body), variant: e.variant_key ?? null, version: e.version ?? null, points: e.max_points ?? null };
  }
  return {
    versions: (raw?.versions ?? []).map((v: any) => ({ key: str(v.id), label: str(v.label), orderIndex: Number(v.order_index ?? 0), pageBreaks: (v.page_breaks ?? []).map((k: unknown) => key(str(k))) })),
    groups: (raw?.mc_groups ?? []).map((g: any) => ({ key: str(g.id), versionKey: str(g.version_id), title: str(g.title), orderIndex: Number(g.order_index ?? 0) })),
    links: (raw?.exercises ?? []).map((e: any) => ({
      exerciseKey: keyOf(str(e.id)),
      orderIndex: Number(e.order_index ?? 0),
      versionKey: e.version_id ? str(e.version_id) : null,
      groupKey: e.mc_group_id ? str(e.mc_group_id) : null,
      subIndex: e.sub_index ?? null,
    })),
    exercises,
  };
}

export type OutlineMark = 'same' | 'moved' | 'added' | 'removed';

/** One exercise line: its details and whether its content differs from the other side's. */
export interface OutlineExercise extends Omit<StructureExercise, 'latex'> {
  key: string;
  changed: boolean;
}

export interface OutlineEntry {
  /** Comparable across both sides: the exercise key, or `mc:` and the member keys. */
  id: string;
  label: string;
  /** A plain exercise: its details. */
  exercise?: OutlineExercise;
  /** MC blocks: the members in order. */
  members?: OutlineExercise[];
  mark: OutlineMark;
  breakBefore: boolean;
}

/** One version, current against proposed; null when that side has no such version. */
export interface OutlineRow {
  label: string;
  current: OutlineEntry[] | null;
  proposed: OutlineEntry[] | null;
}

const nameOf = (s: ExamStructureView, key: string) => s.exercises[key]?.name || key;

/** Content counts as changed only when both sides know the LaTeX and it differs. */
function infoOf(s: ExamStructureView, other: ExamStructureView, key: string): OutlineExercise {
  const e = s.exercises[key];
  const o = other.exercises[key];
  const changed = !!e?.latex && !!o?.latex && e.latex.trim() !== o.latex.trim();
  return { key, name: nameOf(s, key), variant: e?.variant ?? null, version: e?.version ?? null, points: e?.points ?? null, changed };
}

/** One version's items in print order: exercises and MC blocks. */
function itemsOf(s: ExamStructureView, other: ExamStructureView, version: StructureVersion, first: boolean): Omit<OutlineEntry, 'mark'>[] {
  const links = s.links.filter((l) => (l.versionKey ?? (first ? version.key : null)) === version.key);
  const breaks = new Set(version.pageBreaks);
  const items: { order: number; entry: Omit<OutlineEntry, 'mark'> }[] = [];
  for (const l of links) if (!l.groupKey) items.push({ order: l.orderIndex, entry: { id: l.exerciseKey, label: nameOf(s, l.exerciseKey), exercise: infoOf(s, other, l.exerciseKey), breakBefore: breaks.has(l.exerciseKey) } });
  for (const g of s.groups.filter((x) => x.versionKey === version.key)) {
    const members = links.filter((l) => l.groupKey === g.key).sort((a, b) => (a.subIndex ?? 0) - (b.subIndex ?? 0));
    if (members.length === 0) continue;
    const keys = members.map((m) => m.exerciseKey);
    items.push({ order: g.orderIndex, entry: { id: `mc:${[...keys].sort((x, y) => x.localeCompare(y)).join(',')}`, label: g.title, members: keys.map((k) => infoOf(s, other, k)), breakBefore: breaks.has(g.key) || keys.some((k) => breaks.has(k)) } });
  }
  items.sort((a, b) => a.order - b.order);
  return items.map((i) => i.entry);
}

/** The longest common subsequence of two id lists: the items that kept their relative order. */
function stayed(a: string[], b: string[]): Set<string> {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = new Set<string>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      out.add(a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

function mark(items: Omit<OutlineEntry, 'mark'>[], other: Omit<OutlineEntry, 'mark'>[] | null, missing: OutlineMark): OutlineEntry[] {
  const there = new Set((other ?? []).map((i) => i.id));
  const kept = stayed(items.filter((i) => there.has(i.id)).map((i) => i.id), (other ?? []).filter((i) => items.some((x) => x.id === i.id)).map((i) => i.id));
  const markOf = (id: string): OutlineMark => {
    if (!there.has(id)) return missing;
    return kept.has(id) ? 'same' : 'moved';
  };
  return items.map((i) => ({ ...i, mark: markOf(i.id) }));
}

/** Both structures per version label (A–D), with each item marked as kept, moved, added or removed. */
export function compareStructures(current: ExamStructureView, proposed: ExamStructureView): OutlineRow[] {
  const sorted = (s: ExamStructureView) => [...s.versions].sort((a, b) => a.orderIndex - b.orderIndex || a.label.localeCompare(b.label));
  const cur = sorted(current);
  const prop = sorted(proposed);
  const labels = [...new Set([...cur, ...prop].map((v) => v.label))].sort((a, b) => a.localeCompare(b));
  return labels.map((label) => {
    const c = cur.find((v) => v.label === label);
    const p = prop.find((v) => v.label === label);
    const ci = c ? itemsOf(current, proposed, c, c === cur[0]) : null;
    const pi = p ? itemsOf(proposed, current, p, p === prop[0]) : null;
    return { label, current: ci && mark(ci, pi, 'removed'), proposed: pi && mark(pi, ci, 'added') };
  });
}
