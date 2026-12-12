<script lang="ts">
  /** Criterion-sheet text in its Markdown subset (`gradebook/sheetMarkdown.ts`), read-only; *inline* for titles (one line, no lists). Built from the parse tree, never `{@html}`. */
  import { parseInline, parseSheetMarkdown, type MdBlock } from "#lib/gradebook/sheetMarkdown";

  interface Props {
    text: string | undefined;
    inline?: boolean;
    class?: string;
  }

  let { text, inline = false, class: klass = "" }: Props = $props();

  let blocks: MdBlock[] = $derived(inline ? [{ kind: "para", lines: [parseInline(text ?? "")], gap: false }] : parseSheetMarkdown(text));
  let tag = $derived(inline ? "span" : "div");

  const HEADING_CLASS = { 1: "font-semibold text-[1.2em]", 2: "font-semibold text-[1.08em]" } as const;

  function blockClass(block: MdBlock, index: number): string {
    if (inline) return "";
    const gap = block.gap || (block.kind === "heading" && index > 0) ? "mt-1.5" : "";
    return `flex gap-1 ${gap} ${block.kind === "heading" ? HEADING_CLASS[block.level ?? 1] : ""}`;
  }
</script>

<svelte:element this={tag} class="{inline ? '' : 'flex flex-col'} {klass}">
  {#each blocks as block, b (b)}
    <svelte:element this={tag} class={blockClass(block, b)}>
      {#if block.kind === "bullet" || block.kind === "number"}<span class="shrink-0" aria-hidden="true">{block.kind === "bullet" ? "•" : block.marker}</span>{/if}
      <span class="min-w-0">
        {#each block.lines as line, l (l)}{#if l > 0}<br />{/if}{#each line as run, r (r)}{#if run.bold && run.italic}<strong><em>{run.text}</em></strong>{:else if run.bold}<strong>{run.text}</strong>{:else if run.italic}<em>{run.text}</em>{:else}{run.text}{/if}{/each}{/each}
      </span>
    </svelte:element>
  {/each}
</svelte:element>
