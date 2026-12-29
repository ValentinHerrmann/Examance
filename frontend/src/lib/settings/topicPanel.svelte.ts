/** What a settings card tells its topic: that something of it is not saved, and what to clear when the teacher leaves the topic. Cards stay mounted while their topic is hidden. */

import { getContext, onDestroy, setContext, untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

const KEY = Symbol('settings-topic');

export class TopicPanel {
  private readonly failing = new SvelteSet<symbol>();
  private readonly leaving = new Set<() => void>();

  /** A card of this topic holds something that was not saved. */
  get unsaved(): boolean {
    return this.failing.size > 0;
  }

  markUnsaved(card: symbol): void {
    this.failing.add(card);
  }

  clearUnsaved(card: symbol): void {
    this.failing.delete(card);
  }

  onLeave(clear: () => void): () => void {
    this.leaving.add(clear);
    return () => this.leaving.delete(clear);
  }

  leave(): void {
    for (const clear of this.leaving) clear();
  }
}

export const provideTopicPanel = (panel: TopicPanel) => setContext(KEY, panel);

/** Call in a card's script: `unsaved` marks the topic while true, `onLeave` clears the card's messages. Outside the settings page it does nothing. */
export function useTopicPanel(card: { unsaved?: () => boolean; onLeave?: () => void }): void {
  const panel = getContext<TopicPanel | undefined>(KEY);
  if (!panel) return;
  const id = Symbol('settings-card');
  const { unsaved, onLeave } = card;
  const stop = onLeave ? panel.onLeave(onLeave) : undefined;
  if (unsaved) {
    $effect.pre(() => {
      const failing = unsaved();
      untrack(() => (failing ? panel.markUnsaved(id) : panel.clearUnsaved(id)));
    });
  }
  onDestroy(() => {
    stop?.();
    panel.clearUnsaved(id);
  });
}
