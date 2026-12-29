<script lang="ts">
  import type { Snippet } from "svelte";
  import { faArrowLeft } from "@fortawesome/free-solid-svg-icons";
  import HelpButton from "#lib/components/help/HelpButton.svelte";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import type { HelpTopicId } from "#lib/help/topics";
  import Icon from "./Icon.svelte";

  /** Page/section title bar. Wraps on narrow screens; never accent-coloured. */
  interface Props {
    title: string;
    subtitle?: string | undefined;
    /** Puts the subtitle muted on the title's line instead of below it (saves a row). */
    subtitleInline?: boolean;
    level?: "h1" | "h2";
    /** Renders a subtle "?" next to the title that opens the help panel there. */
    helpTopic?: HelpTopicId | undefined;
    /** Link above the title, e.g. back to the parent list. */
    back?: { href: string; label: string } | undefined;
    /** Muted line under the title, e.g. the exam a step page belongs to. */
    context?: string | undefined;
    /** An explanation shown behind an info icon instead of a subtitle line (saves a row). */
    hint?: string | undefined;
    meta?: Snippet;
    actions?: Snippet;
  }

  let {
    title,
    subtitle = undefined,
    subtitleInline = false,
    level = "h1",
    helpTopic = undefined,
    back = undefined,
    context = undefined,
    hint = undefined,
    meta,
    actions,
  }: Props = $props();
</script>

<div class="mb-3 xl:mb-5">
  <!-- `flex-auto`: the title asks for its full width, so the actions wrap below it instead of covering it. -->
  <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div class="min-w-0 flex-auto">
      <div class="flex min-w-0 items-center gap-2">
        {#if back}
          <a
            href={back.href}
            class="-m-2 inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-2 p-2 text-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-muted no-underline hover:text-content"
            aria-label={back.label}
            title={back.label}
          >
            <Icon icon={faArrowLeft} /><span class="sr-only sm:not-sr-only">{back.label}</span>
          </a>
        {/if}
        {#if level === "h1"}
          <h1 class="m-0 flex min-w-0 items-baseline gap-2 text-2xl font-bold tracking-tight text-content xl:text-3xl">
            {#if context}<span class="sr-only">{context}</span>{/if}<span class="min-w-0 break-normal">{title}</span>{#if subtitle && subtitleInline}<span class="text-sm text-muted">{subtitle}</span>{/if}
          </h1>
        {:else}
          <h2 class="m-0 min-w-0 text-xl font-semibold break-words text-content">{title}</h2>
        {/if}
        {#if hint}<InfoTip text={hint} />{/if}
        {#if helpTopic}
          <HelpButton topic={helpTopic} />
        {/if}
      </div>
      <!-- `w-0 min-w-full`: a long exam name wraps and never widens the title's own room; the heading itself says it to screen readers. -->
      {#if context}<p aria-hidden="true" class="m-0 w-0 min-w-full line-clamp-2 text-sm wrap-anywhere text-muted" title={context}>{context}</p>{/if}
      {#if subtitle && !subtitleInline}
        <p class="mt-1 mb-0 text-sm text-muted">{subtitle}</p>
      {/if}
      {@render meta?.()}
    </div>
    {#if actions}
      <div class="flex max-w-full min-w-0 flex-wrap items-center gap-2 *:max-w-full">{@render actions?.()}</div>
    {/if}
  </div>
</div>
