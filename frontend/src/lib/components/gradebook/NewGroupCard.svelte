<script lang="ts">
  /** The first card of `PlanBoard` (#430): a student dropped here, or picked and then this tapped, gets a group of their own; a tap without a pick adds an empty group. */
  import { createDroppable } from "@dnd-kit/svelte";
  import { faPlus } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Icon } from "#lib/components/ui";

  interface Props {
    large: boolean;
    picked: string | null;
    onAdd: (studentId?: string) => void;
  }

  let { large, picked, onAdd }: Props = $props();

  const drop = createDroppable({ id: "new", accept: "student" });
</script>

<button
  {@attach drop.attach}
  type="button"
  class="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-3 text-center {drop.isDropTarget || picked ? 'border-primary bg-highlight text-accent' : 'border-line bg-transparent text-muted hover:border-line-strong hover:text-content'}"
  title={$t("gradebook.plan.newGroupHint")}
  onclick={() => onAdd(picked ?? undefined)}
>
  <Icon icon={faPlus} class={large ? "text-2xl" : "text-lg"} />
  <span class="font-semibold {large ? 'text-xl' : 'text-sm'}">{$t("gradebook.plan.newGroup")}</span>
  <span class="text-xs">{$t("gradebook.plan.newGroupHint")}</span>
</button>
