/** The result links this tab made (issue #608): nobody scans a slip in the demo, so its share page opens them as the student. */
import { writable } from 'svelte/store';

export interface DemoResultLink {
  name: string;
  url: string;
  /** What the student types, when the link asks for it. */
  code: string | null;
}

export const demoResultLinks = writable<DemoResultLink[]>([]);

let sealed: DemoResultLink[] = [];

export function rememberResultLink(link: DemoResultLink): void {
  sealed.push(link);
}

/** Offers the links once the run is over: leaving the page earlier would cut it short. */
export function showResultLinks(): void {
  const urls = new Set(sealed.map((l) => l.url));
  demoResultLinks.update((links) => [...links.filter((l) => !urls.has(l.url)), ...sealed]);
  sealed = [];
}
