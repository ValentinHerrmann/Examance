<script lang="ts">
  import { t } from "#lib/i18n";
  import { Button, Popover, TextInput } from "#lib/components/ui";
  import { TEXT_MARK_FONT, TEXT_MARK_MAX, TEXT_MARK_SIZES } from "#lib/grading/strokeGeometry";

  /** The text tool's input at the click (issue #361): one line, three sizes; Enter places it, Escape or a click elsewhere drops it. */
  type Size = keyof typeof TEXT_MARK_SIZES;
  type Entry = { text: string; fontPx: number };

  const SIZES: Size[] = ["small", "normal", "large"];
  const sizeKey = { small: "grading.toolbar.textSmall", normal: "grading.toolbar.textNormal", large: "grading.toolbar.textLarge" } as const;

  let open = $state(false);
  let at = $state<{ x: number; y: number } | null>(null);
  let text = $state("");
  // The size stays for the next mark, like a pen's colour.
  let size = $state<Size>("normal");
  let resolve: ((entry: Entry | null) => void) | null = null;

  function settle(entry: Entry | null) {
    resolve?.(entry);
    resolve = null;
    open = false;
  }

  /** Opens the input at a screen point; resolves with the words, or null when cancelled. */
  export function ask(point: { clientX: number; clientY: number }): Promise<Entry | null> {
    settle(null);
    at = { x: point.clientX, y: point.clientY };
    text = "";
    // After the opening pointerdown has passed the popover's outside-click listener, or it would close at once.
    setTimeout(() => (open = true));
    return new Promise((r) => (resolve = r));
  }

  function place() {
    const words = text.trim();
    if (words) settle({ text: words, fontPx: TEXT_MARK_SIZES[size] });
  }

  function focusOnMount(node: HTMLElement) {
    queueMicrotask(() => node.querySelector("input")?.focus());
  }
</script>

<Popover bind:open anchorPoint={at} onClose={() => settle(null)} panelClass="p-2">
  <form
    class="flex w-64 flex-col gap-2"
    use:focusOnMount
    onsubmit={(e) => {
      e.preventDefault();
      place();
    }}
  >
    <TextInput bind:value={text} size="sm" maxlength={TEXT_MARK_MAX} placeholder={$t("grading.toolbar.textPlaceholder")} aria-label={$t("grading.toolbar.textTitle")} style="font-family: {TEXT_MARK_FONT.family}" />
    <div class="flex items-center gap-1" role="group" aria-label={$t("grading.toolbar.textSize")}>
      {#each SIZES as option (option)}
        <Button size="sm" variant="text" severity="secondary" pressed={size === option} onClick={() => (size = option)}>{$t(sizeKey[option])}</Button>
      {/each}
      <Button size="sm" type="submit" class="ml-auto" disabled={!text.trim()}>{$t("grading.toolbar.textPlace")}</Button>
    </div>
  </form>
</Popover>
