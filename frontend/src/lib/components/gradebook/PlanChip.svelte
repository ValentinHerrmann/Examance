<script lang="ts">
  /** One student in `PlanBoard`: dragged to another row, or picked (tap, Enter, Space) and then placed; Escape drops the pick. */
  import { t } from "#lib/i18n";

  interface Props {
    name: string;
    picked: boolean;
    readonly?: boolean;
    /** Projector size (`PlanBoard presentation`). */
    large?: boolean;
    onDragStart: (event: DragEvent) => void;
    onPick: (picked: boolean) => void;
  }

  let { name, picked, readonly = false, large = false, onDragStart, onPick }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    if (readonly) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onPick(!picked);
    } else if (e.key === "Escape") onPick(false);
  }
</script>

<span
  role="button"
  tabindex={readonly ? -1 : 0}
  draggable={!readonly}
  class="inline-flex max-w-full items-center gap-1 rounded-full border {large ? 'px-3 py-1 text-xl' : 'px-2 py-0.5 text-sm'} {picked ? 'border-primary bg-highlight font-semibold' : 'border-line bg-surface-raised'} {readonly ? '' : 'cursor-grab'}"
  aria-pressed={picked}
  title={readonly ? undefined : $t("gradebook.plan.chipHint")}
  ondragstart={onDragStart}
  onclick={() => !readonly && onPick(!picked)}
  {onkeydown}
>
  <span class="truncate">{name}</span>
</span>
