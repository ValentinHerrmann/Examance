<script lang="ts">
  import { faArrowRight, faCircleInfo, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { openHelp } from "#lib/stores/helpStore";
  import type { HelpTopicId } from "#lib/help/topics";
  import { Button, Popover } from "#lib/components/ui";

  /** Micro-help for one control where `Field`'s `hint` cannot be used. Opens on click and hover (touch has no hover). */
  interface Props {
    text: string;
    /** When set, the popover offers a link into the full help topic. */
    topic?: HelpTopicId | undefined;
    class?: string;
    /** Another icon in place of the (i), e.g. a save status (`ui/SaveStatus`); the tip behaves the same. */
    icon?: IconDefinition;
    /** Colour classes for that icon. */
    iconClass?: string;
    spin?: boolean;
    /** Accessible name of the trigger; defaults to "show tip". */
    label?: string;
    /** Shows `label` as the trigger (dotted underline) in place of an icon, e.g. for figures whose name wants explaining. */
    asText?: boolean;
  }

  let { text, topic = undefined, class: className = "", icon = faCircleInfo, iconClass = "", spin = false, label = undefined, asText = false }: Props = $props();

  let open = $state(false);
  let wrapper: HTMLElement | undefined = $state();
  const uid = $props.id();
  const id = `infotip-${uid}`;

  function close() {
    open = false;
  }

  function toggle(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    open = !open;
  }

  function onFocusOut(event: FocusEvent) {
    if (!wrapper?.contains(event.relatedTarget as Node | null)) close();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  bind:this={wrapper}
  class="inline-flex {className}"
  onmouseenter={() => (open = true)}
  onmouseleave={close}
  onfocusout={onFocusOut}
>
  <Popover bind:open panelClass="w-64 max-w-[calc(100vw-1rem)] p-3 text-sm font-normal whitespace-normal text-muted sm:w-72">
    {#snippet trigger()}
      {#if asText}
        <button
          type="button"
          class="cursor-help border-0 bg-transparent p-0 text-left underline decoration-dotted decoration-from-font underline-offset-4 hover:text-content pointer-coarse:min-h-11"
          aria-expanded={open}
          aria-describedby={open ? id : undefined}
          onclick={toggle}
        >{label}</button>
      {:else}
        <Button
          variant="text"
          severity="secondary"
          size="sm"
          iconOnly
          {icon}
          {spin}
          ariaLabel={label ?? $t("help.ui.showTip")}
          class="size-6! text-sm pointer-coarse:size-11! {iconClass}"
          aria-expanded={open}
          aria-describedby={open ? id : undefined}
          onClick={toggle}
        />
      {/if}
    {/snippet}
    <span {id} role="tooltip" class="block">
      {text}
      {#if topic}
        <Button
          variant="text"
          size="sm"
          class="mt-1.5 min-h-0! p-0!"
          iconRight={faArrowRight}
          onClick={(event) => {
            event.stopPropagation();
            event.preventDefault();
            close();
            if (topic) openHelp(topic);
          }}
        >
          {$t("help.ui.moreInfo")}
        </Button>
      {/if}
    </span>
  </Popover>
</span>
