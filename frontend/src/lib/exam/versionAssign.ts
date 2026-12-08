/** Assigning versions to many students at once (Students step, issues #339, #348): pure, so the dialog's preview is exactly what is saved. */

export type AssignMethod = 'alternate' | 'blocks' | 'random';

/** A random integer in [0, n), from the platform's CSPRNG. */
function randomBelow(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

/** Version ids for *count* students in list order: alternating (A B A B …, the seating order), in blocks (A A B B), or randomly; every way splits as evenly as possible. */
export function versionSequence(count: number, versionIds: readonly string[], method: AssignMethod, random: (n: number) => number = randomBelow): string[] {
  const n = versionIds.length;
  if (n === 0 || count <= 0) return [];
  if (method === 'blocks') {
    // The first `count % n` blocks are one longer.
    const base = Math.floor(count / n);
    const extra = count % n;
    return versionIds.flatMap((id, i) => Array<string>(base + (i < extra ? 1 : 0)).fill(id));
  }
  const cycle = Array.from({ length: count }, (_, i) => versionIds[i % n]);
  if (method === 'alternate') return cycle;
  for (let i = cycle.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [cycle[i], cycle[j]] = [cycle[j], cycle[i]];
  }
  return cycle;
}

/** The planned version each student gets when a retake is created: the chosen ones the retake; with a *baseId* (the exam had one version so far) every other one without a planned version that base version (their papers were written on it, and several versions block copies for unassigned students), otherwise they stay unplanned for the Assign versions dialog. Only changed students are returned, keyed by `pseudonymHmac`. */
export function retakeAssignments(
  students: readonly { pseudonymHmac: string; versionId?: string | null }[],
  chosen: ReadonlySet<string>,
  retakeId: string,
  baseId: string | null
): Map<string, string> {
  const changes = new Map<string, string>();
  for (const st of students) {
    const target = chosen.has(st.pseudonymHmac) ? retakeId : st.versionId || baseId;
    if (target && target !== st.versionId) changes.set(st.pseudonymHmac, target);
  }
  return changes;
}
