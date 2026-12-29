<script lang="ts">
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { onDestroy, onMount, untrack } from "svelte";
  import { t, translate } from "#lib/i18n";
  import { Alert, Card, SaveStatus, Switch } from "#lib/components/ui";
  import { apiErrorMessage } from "#lib/api/client";
  import { createAutosave } from "#lib/utils/autosave";
  import HelpButton from "#lib/components/help/HelpButton.svelte";
  import { entriesError, type LatexPackageEntry } from "#lib/latex/packages";
  import {
    fetchAccountPackages,
    getAllSubjectPackages,
    getTemplatePackages,
    saveAccountPackages,
    type TemplatePackages,
  } from "#lib/latex/packageSettings";
  import PackageEntriesEditor from "./PackageEntriesEditor.svelte";
  import PackageResultView from "./PackageResultView.svelte";
  import TemplatePackagesTable from "./TemplatePackagesTable.svelte";

  /** The account's LaTeX packages (issue #108), added to every exam and exercise preview. Shows what the template loads, lets the teacher pass options to it, and previews the merged result. Saves itself once the list is valid (issue #232). */

  let template = $state.raw<TemplatePackages | null>(null);
  let saved = $state.raw<LatexPackageEntry[]>([]);
  let draft = $state.raw<LatexPackageEntry[]>([]);
  let loading = $state(true);
  let loadFailed = $state(false);
  let error = $state("");
  let showInvalid = $state(false);
  let allSubject = $state(false);
  let allSubjectBusy = $state(false);
  let editor: ReturnType<typeof PackageEntriesEditor> | undefined = $state();

  // Order is load order, so a reordered list counts as a change.
  let dirty = $derived(JSON.stringify(draft) !== JSON.stringify(saved));
  let invalid = $derived(entriesError(draft) !== null);
  let templateNames = $derived(new Set(template?.packages.map((p) => p.name) ?? []));
  let adjusted = $derived(new Set(draft.filter((e) => e.kind === "package" && e.options).map((e) => e.name)));

  // An invalid list stays unsaved; its error shows under the editor.
  async function save() {
    const sent = draft;
    // Shown only once a save was skipped, not while a just-added row is still empty.
    showInvalid = entriesError(sent) !== null;
    if (showInvalid) return "invalid" as const;
    if (JSON.stringify(sent) === JSON.stringify(saved)) return;
    const stored = await saveAccountPackages(sent);
    saved = stored;
    // Edits made during the save stay; the next save takes them.
    if (draft === sent) draft = stored;
  }

  // The subject-package switch saves at once, with the list as last stored (a draft in progress stays out of it).
  async function toggleAllSubject(next: boolean) {
    allSubjectBusy = true;
    try {
      await saveAccountPackages(saved, next);
      error = "";
    } catch (err) {
      allSubject = !next;
      error = translate("latexPackages.account.subject.failed", { message: apiErrorMessage(err, "") });
    } finally {
      allSubjectBusy = false;
    }
  }

  const autosave = createAutosave({ run: save });
  onDestroy(() => autosave.dispose());
  useTopicPanel({
    unsaved: () => !loadFailed && (!!error || ["error", "invalid"].includes($autosave.state)),
    onLeave: () => {
      if (!loadFailed) error = "";
    },
  });

  onMount(async () => {
    const [account, templateResult] = await Promise.allSettled([fetchAccountPackages(), getTemplatePackages()]);
    if (account.status === "fulfilled") {
      saved = draft = account.value;
      allSubject = getAllSubjectPackages();
    } else {
      loadFailed = true;
      error = translate("latexPackages.account.loadFailed", { message: (account.reason as Error)?.message ?? "" });
    }
    if (templateResult.status === "fulfilled") template = templateResult.value;
    loading = false;
  });

  // Every edit schedules a save; going back to the stored list after an invalid one clears the warning.
  $effect.pre(() => {
    const d = dirty;
    void draft;
    untrack(() => {
      if (d || $autosave.state === "invalid") autosave.schedule();
    });
  });
</script>

<div id="latex-packages" class="scroll-mt-16 lg:scroll-mt-4">
  <Card>
    <h2 class="m-0 mb-1 flex items-center gap-2 text-lg font-semibold text-content">
      {$t("latexPackages.account.heading")}
      <HelpButton topic="exercises" size="sm" />
      <SaveStatus status={$autosave} class="ml-auto text-base font-normal" />
    </h2>
    <p class="mt-0 mb-4 text-sm text-muted">{$t("latexPackages.account.description")}</p>
    {#if error}
      <Alert severity="danger" class="mb-3" onDismiss={() => (error = "")}>{error}</Alert>
    {/if}

    {#if !loading && !loadFailed}
      <section class="flex min-w-0 flex-col gap-2">
        <h3 class="m-0 text-base font-semibold text-content">{$t("latexPackages.account.own")}</h3>
        <PackageEntriesEditor
          bind:this={editor}
          bind:entries={draft}
          idPrefix="account-packages"
          {templateNames}
          emptyText={$t("latexPackages.account.empty")}
        />
        {#if invalid && showInvalid}
          <p class="m-0 text-xs text-danger-fg">{$t("latexPackages.account.invalid")}</p>
        {/if}
      </section>

      <section class="mt-4 flex min-w-0 flex-col gap-2">
        <h3 class="m-0 text-base font-semibold text-content">{$t("latexPackages.account.subject.heading")}</h3>
        <Switch
          bind:checked={allSubject}
          disabled={allSubjectBusy}
          label={$t("latexPackages.account.subject.toggle")}
          onChange={toggleAllSubject}
        />
        <p class="m-0 text-sm text-muted">{$t("latexPackages.account.subject.description")}</p>
      </section>

      <details class="mt-4 min-w-0">
        <summary class="cursor-pointer text-base font-medium text-content">{$t("latexPackages.result.heading")}</summary>
        <div class="mt-2">
          <PackageResultView layers={[{ source: "account", entries: draft }]} />
        </div>
      </details>

      <section class="mt-4 flex min-w-0 flex-col gap-2">
        <h3 class="m-0 text-base font-semibold text-content">{$t("latexPackages.template.heading")}</h3>
        <p class="m-0 text-sm text-muted">{$t("latexPackages.template.description")}</p>
        {#if template}
          <TemplatePackagesTable {template} {adjusted} onAdjust={(name) => editor?.focusOptions(name)} />
        {:else}
          <p class="m-0 text-sm text-muted">{$t("latexPackages.template.loadFailed")}</p>
        {/if}
      </section>
    {/if}
  </Card>
</div>
