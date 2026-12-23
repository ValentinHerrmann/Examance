/** What refused writes were about, read from their paths, for `RejectedWritesNotice.svelte`. */
export type RejectedKind = 'students' | 'papers' | 'points' | 'exam' | 'courses' | 'other';

export interface RejectedGroup {
  examId?: string;
  kinds: RejectedKind[];
}

function kindOf(url: string): RejectedKind {
  if (/^\/(courses|roster|gradebook|participation)(\/|$)/.test(url)) return 'courses';
  if (!url.startsWith('/exams')) return 'other';
  if (url.includes('/scores')) return 'points';
  if (url.includes('/submissions')) return 'papers';
  return url.includes('/students') ? 'students' : 'exam';
}

/** One group per exam, everything else together, each kind once. */
export function rejectedGroups(urls: readonly string[]): RejectedGroup[] {
  const groups = new Map<string | undefined, RejectedGroup>();
  for (const url of urls) {
    const examId = /^\/exams\/([^/?]+)/.exec(url)?.[1];
    const group = groups.get(examId) ?? { examId, kinds: [] };
    const kind = kindOf(url);
    if (!group.kinds.includes(kind)) group.kinds.push(kind);
    groups.set(examId, group);
  }
  return [...groups.values()];
}
