<script lang="ts">
  /** One topic of the settings page. Its cards stay mounted while another topic is open, so unsaved input survives; a dialog opened from a card keeps the topic on screen until it closes (Back while a recovery code is shown). */
  import { untrack, type Snippet } from "svelte";
  import { provideTopicPanel, type TopicPanel } from "#lib/settings/topicPanel.svelte";

  interface Props {
    panel: TopicPanel;
    label: string;
    open: boolean;
    /** The dialog that held this topic closed with the focus still in here. */
    onReleased: () => void;
    children: Snippet;
  }

  let { panel, label, open, onReleased, children }: Props = $props();

  let section: HTMLElement | undefined = $state();
  let held = $state(false);
  let wasOpen = untrack(() => open);

  untrack(() => provideTopicPanel(panel));

  const hasDialog = () => !!section?.querySelector('[aria-modal="true"]');

  export function focus() {
    section?.focus({ preventScroll: true });
  }

  $effect.pre(() => {
    const isOpen = open;
    untrack(() => {
      if (wasOpen && !isOpen) {
        held = hasDialog();
        panel.leave();
      }
      wasOpen = isOpen;
    });
  });

  // Hides the topic once the dialog that held it is gone.
  $effect(() => {
    if (!held || !section) return;
    const watch = new MutationObserver(() => {
      if (hasDialog()) return;
      const hadFocus = !!section?.contains(document.activeElement);
      held = false;
      if (hadFocus && !open) onReleased();
    });
    watch.observe(section, { childList: true, subtree: true });
    return () => watch.disconnect();
  });
</script>

<section bind:this={section} aria-label={label} tabindex="-1" hidden={!open && !held} class="flex min-w-0 flex-col gap-4 focus-landing">
  {@render children()}
</section>
