/** Fork networks of shared exams, exercise groups and criterion sheets (issue #251, docs/dev/exam_sharing.md): the server places every listed item; this groups them for the shared views. Pure. */

import type { ApiSchemas } from '#lib/api/schemas';

export type NetworkRole = 'head' | 'fork' | 'last_shared';
export type HeadState = 'shared' | 'own' | 'unavailable';

/** Where a shared item sits among the forks of one original, as the server sends it (`NetworkInfo`). */
export interface NetworkInfo {
  rootId: string;
  role: NetworkRole;
  headState: HeadState;
  /** Shared forks without own changes, folded away by the server. */
  unchangedForks: number;
  /** The parent's sharer, only when the parent is itself shared with the viewer. */
  forkedFromEmail: string | null;
}

/** One entry of a shared view: the original (when shared with the viewer), its changed forks, and what was folded away. */
export interface NetworkGroup<T> {
  rootId: string;
  headState: HeadState;
  head: T | null;
  forks: T[];
  /** Offered while the original is gone and no fork has own changes. */
  lastShared: T | null;
  unchangedForks: number;
}

export function mapNetwork(raw: ApiSchemas['NetworkInfo'] | null | undefined): NetworkInfo | null {
  if (!raw) return null;
  return {
    rootId: String(raw.root_id),
    role: raw.role,
    headState: raw.head_state,
    unchangedForks: Number(raw.unchanged_forks ?? 0),
    forkedFromEmail: raw.forked_from_email ?? null,
  };
}

/** Groups *items* by network in first-seen order; an item without network info (an exercise without a group) is its own network. */
export function groupByNetwork<T>(items: T[], networkOf: (item: T) => NetworkInfo | null, keyOf: (item: T) => string): NetworkGroup<T>[] {
  const groups = new Map<string, NetworkGroup<T>>();
  for (const item of items) {
    const info = networkOf(item);
    const rootId = info?.rootId ?? `item:${keyOf(item)}`;
    let group = groups.get(rootId);
    if (!group) {
      group = { rootId, headState: info?.headState ?? 'shared', head: null, forks: [], lastShared: null, unchangedForks: info?.unchangedForks ?? 0 };
      groups.set(rootId, group);
    }
    const role = info?.role ?? 'head';
    if (role === 'head') group.head = item;
    else if (role === 'fork') group.forks.push(item);
    else group.lastShared = item;
  }
  return [...groups.values()];
}

/** The item a group shows first: the original, else the last shared version, else its first fork. */
export function leadOf<T>(group: NetworkGroup<T>): T | null {
  return group.head ?? group.lastShared ?? group.forks[0] ?? null;
}
