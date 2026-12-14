<script lang="ts">
  // Opens the exercise editor for one exercise, loading it on demand: it pulls CodeMirror and the PDF preview, which list pages must not load up front (#414).
  import type { ExerciseRecord } from "#lib/db/schema";
  import { t } from "#lib/i18n";
  import { Modal } from "#lib/components/ui";

  interface Props {
    exercise: ExerciseRecord;
    onClose: () => void;
    onSave?: () => void;
  }

  let { exercise, onClose, onSave }: Props = $props();
</script>

{#await import("#lib/components/ExerciseEditorModal.svelte") then { default: ExerciseEditorModal }}
  <ExerciseEditorModal isOpen editingExercise={exercise} {onClose} onSave={() => onSave?.()} />
{:catch}
  <!-- A chunk that failed to load (offline after a deploy) still says so instead of showing nothing. -->
  <Modal open size="small" {onClose} error={$t("common.loadFailedShort")} />
{/await}
