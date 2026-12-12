<script lang="ts">
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { Tabs } from "#lib/components/ui";

  /** The exam merge dialogs' split (issue #251): changes left, the exam preview right and sticky on a wide dialog; a "Changes | Exam preview" switch on a narrow one. Both stay mounted, so the preview compiles while the changes are shown. */
  interface Props {
    changesPane: Snippet;
    previewPane: Snippet;
  }

  let { changesPane, previewPane }: Props = $props();

  let tab = $state("changes");
  let items = $derived([
    { id: "changes", label: $t("examSharing.merge.tabChanges") },
    { id: "preview", label: $t("examSharing.merge.tabPreview") },
  ]);
</script>

<Tabs {items} value={tab} label={$t("examSharing.merge.tabPreview")} onChange={(id) => (tab = id)} class="mb-3 @xl:hidden" />
<div class="grid grid-cols-1 gap-4 @xl:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]">
  <div class="min-w-0 flex-col gap-3 {tab === 'changes' ? 'flex' : 'hidden'} @xl:flex">
    {@render changesPane()}
  </div>
  <!-- A fixed height (the dialog minus its header and footer), so the PDF fills the column instead of shrinking to its content (issue #210). -->
  <div class="h-[calc(100dvh-12rem)] min-h-96 min-w-0 {tab === 'preview' ? 'block' : 'hidden'} @xl:sticky @xl:top-0 @xl:block @xl:self-start">
    {@render previewPane()}
  </div>
</div>
