<script lang="ts">
  import { t } from "#lib/i18n";
  import { Button, Popover, Textarea } from "#lib/components/ui";
  import { markLines, TEXT_MARK_FONT, TEXT_MARK_LINES, TEXT_MARK_MAX, TEXT_MARK_SIZES } from "#lib/grading/strokeGeometry";

  /** The text tool's input at the click (issue #361): up to three wrapped lines, three sizes; Enter places it, Shift+Enter breaks the line, Escape or a click elsewhere drops it. */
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
  // Editing a placed mark borrows its size; the next new mark gets the teacher's own choice again.
  let ownSize: Size | null = null;
  // A placed mark whose size is none of the three keeps it until a size is picked, so editing the words never rewrites the size.
  let keepPx: number | null = $state(null);

  function settle(entry: Entry | null) {
    resolve?.(entry);
    resolve = null;
    if (ownSize) size = ownSize;
    ownSize = null;
    keepPx = null;
    open = false;
  }

  /** Opens the input at a screen point, prefilled with `initial` to edit a placed mark; resolves with the words, or null when cancelled. */
  export function ask(point: { clientX: number; clientY: number }, initial?: Entry): Promise<Entry | null> {
    settle(null);
    at = { x: point.clientX, y: point.clientY };
    text = initial?.text ?? "";
    const initialSize = SIZES.find((s) => TEXT_MARK_SIZES[s] === initial?.fontPx);
    keepPx = initial && !initialSize ? initial.fontPx : null;
    if (initialSize) {
      ownSize = size;
      size = initialSize;
    }
    // After the opening pointerdown has passed the popover's outside-click listener, or it would close at once.
    setTimeout(() => (open = true));
    return new Promise((r) => (resolve = r));
  }

  /** The size the next mark gets, for the hover caret. */
  export function fontPx(): number {
    return TEXT_MARK_SIZES[size];
  }

  let lineCount = $derived(markLines(text).length);
  let fits = $derived(lineCount > 0 && lineCount <= TEXT_MARK_LINES);

  function place() {
    // Stored with its own line breaks only; the renderer wraps the rest.
    const words = text.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
    if (words && fits) settle({ text: words, fontPx: keepPx ?? TEXT_MARK_SIZES[size] });
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    place();
  }

  function focusOnMount(node: HTMLElement) {
    queueMicrotask(() => node.querySelector("textarea")?.focus());
  }
</script>

<Popover bind:open anchorPoint={at} onClose={() => settle(null)} panelClass="p-2">
  <form
    class="flex w-72 flex-col gap-2"
    use:focusOnMount
    onsubmit={(e) => {
      e.preventDefault();
      place();
    }}
  >
    <Textarea
      bind:value={text}
      size="sm"
      rows={TEXT_MARK_LINES}
      maxlength={TEXT_MARK_MAX * TEXT_MARK_LINES}
      invalid={lineCount > TEXT_MARK_LINES}
      placeholder={$t("grading.toolbar.textPlaceholder")}
      aria-label={$t("grading.toolbar.textTitle")}
      style="font-family: {TEXT_MARK_FONT.family}"
      onkeydown={onKeydown}
    />
    <p class="text-xs {lineCount > TEXT_MARK_LINES ? 'text-danger-fg' : 'text-muted'}">{$t("grading.toolbar.textLines", { count: lineCount, max: TEXT_MARK_LINES })}</p>
    <div class="flex items-center gap-1" role="group" aria-label={$t("grading.toolbar.textSize")}>
      {#each SIZES as option (option)}
        <Button size="sm" variant="text" severity="secondary" pressed={keepPx === null && size === option} onClick={() => {
            size = option;
            keepPx = null;
          }}>{$t(sizeKey[option])}</Button>
      {/each}
      <Button size="sm" type="submit" class="ml-auto" disabled={!fits}>{$t("grading.toolbar.textPlace")}</Button>
    </div>
  </form>
</Popover>
