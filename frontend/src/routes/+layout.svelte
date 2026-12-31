<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import "../app.css";
  import "./+layout.css";
  import { onMount, untrack, type Snippet } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { get } from "svelte/store";
  import { registerHygieneListeners, lockSession } from "#lib/db/hygiene";
  import {
    sessionStore,
    isUnlocked,
    markSessionReady,
  } from "#lib/stores/session";
  import { vaultIntegrityStore } from "#lib/stores/vaultIntegrity";
  import { ApiError, refreshSession } from "#lib/api/client";
  import { accessRefreshDue } from "#lib/api/accessExpiry";
  import {
    storagePolicyStore,
  } from "#lib/stores/storagePolicy";
  import { safeLocalStorage } from "#lib/utils/storage";
  import { registerCspDiagnostics } from "#lib/utils/cspDiagnostics";
  import {
    frontendVersion,
    displayVersionUrl,
    backendVersionStore,
    versionStatus,
    refreshBackendVersion,
  } from "#lib/stores/versionStore";
  import {
    registerNavigationGuard,
    isGradeActivePath,
    isPublicPath,
    isAdminPath,
    studentLinkRepair,
    ADMIN_HOME,
  } from "#lib/stores/navigationStore";
  import { IMPORT_ACCEPT } from "#lib/archive/format";
  import ImportConflictModal from "#lib/components/storage/ImportConflictModal.svelte";
  import ArchiveReportModal from "#lib/components/storage/ArchiveReportModal.svelte";
  import ExportOptionsModal from "#lib/components/export/ExportOptionsModal.svelte";
  import HeldWritesBanner from "#lib/components/storage/HeldWritesBanner.svelte";
  import RejectedWritesNotice from "#lib/components/storage/RejectedWritesNotice.svelte";
  import OrphanedResultsNotice from "#lib/components/storage/OrphanedResultsNotice.svelte";
  import StorageModeSwitchWizard from "#lib/components/storage/StorageModeSwitchWizard.svelte";
  import { pendingSwitchStore, switchOwnedHere, requestedModeSwitch } from "#lib/services/storageModeSwitch";
  import { loadWorkspace, localResultCount, openWorkspace, refreshCapabilities } from "#lib/db/workspace";
  import { runPseudonymRekey } from "#lib/services/pseudonymRekey";
  import { startStatisticsSync } from "#lib/analytics/statisticsSync";
  import type { StorageMode } from "#lib/stores/storagePolicy";
  import { workspaceStatusStore } from "#lib/stores/workspaceState";
  import { effectiveLatexStore } from "#lib/stores/capabilities";
  import { cancelLocalLatexEnginePreload, preloadLocalLatexEngine } from "#lib/latex/preload";
  import { registerWorkspaceSync, switchRunningElsewhere } from "#lib/stores/workspaceSync";
  import WorkspaceBlocked from "#lib/components/storage/WorkspaceBlocked.svelte";
  import AppNavbar from "#lib/components/layout/AppNavbar.svelte";
  import AppFooter from "#lib/components/layout/AppFooter.svelte";
  import NavDrawer from "#lib/components/layout/NavDrawer.svelte";
  import ExamSidebar from "#lib/components/layout/ExamSidebar.svelte";
  import { examNavContext } from "#lib/stores/shell";
  import { theme, applyTheme } from "#lib/stores/theme";
  import { Alert, Button, PageShell } from "#lib/components/ui";
  import UpdateNotice from "#lib/components/layout/UpdateNotice.svelte";
  import MaintenanceNotice from "#lib/components/layout/MaintenanceNotice.svelte";
  import DomainMoveNotice from "#lib/components/layout/DomainMoveNotice.svelte";
  import PasskeyNudge from "#lib/components/layout/PasskeyNudge.svelte";
  import DemoStrip from "#lib/components/demo/DemoStrip.svelte";
  import DemoLoading from "#lib/components/demo/DemoLoading.svelte";
  import LocalLatexNotice from "#lib/components/settings/LocalLatexNotice.svelte";
  import DomainMoveHybridPanel from "#lib/components/layout/DomainMoveHybridPanel.svelte";
  import { onOldAddress } from "#lib/domainMove";
  import StorageChoiceModal from "#lib/components/storage/StorageChoiceModal.svelte";
  import SessionTimeoutWarning from "#lib/components/SessionTimeoutWarning.svelte";
  import HttpCatModal from "#lib/components/HttpCatModal.svelte";
  import PreviewBanner from "#lib/components/layout/PreviewBanner.svelte";
  import LatexDownloadProgress from "#lib/components/latex/LatexDownloadProgress.svelte";
  import HelpModal from "#lib/components/help/HelpModal.svelte";
  import AppDialogHost from "#lib/components/common/AppDialogHost.svelte";
  import { tellUser } from "#lib/stores/appDialogs";
  import ShareQuestionHost from "#lib/components/exercise-library/ShareQuestionHost.svelte";
  import ModuleQuestionModal from "#lib/components/modules/ModuleQuestionModal.svelte";
  import ModuleOffNotice from "#lib/components/modules/ModuleOffNotice.svelte";
  import { moduleOn, modulesForPath } from "#lib/modules/modules";
  import { helpSeen, helpStore, openHelp, toggleHelp } from "#lib/stores/helpStore";
  import { locale, t, translate } from "#lib/i18n";

  interface Props {
    children?: Snippet;
  }

  let { children }: Props = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let isInitializing = $state(true);
  // The demo fills its memory with the example data first (issue #608).
  let demoLoading = $state(__IS_DEMO__);
  let showFocusNav = false;

  // The storage-mode move dialog, opened from the banners below (interrupted move, stray results).
  let resumeBannerDismissed = $state(false);
  // A move a reload or crash interrupted: running it again is safe (every step is an upsert).
  let interruptedSwitch = $derived($pendingSwitchStore && !$switchOwnedHere ? $pendingSwitchStore : null);
  // Results still held in this browser (hybrid's home, or leftovers after the account left hybrid).
  let localResults = $state(0);
  let hybridHintDismissed = $state(false);
  let workspaceExportOpen = $state(false);
  let workspaceReady = $derived($workspaceStatusStore.state === "ok" && page.url.pathname !== "/unlock");
  // Domain move (issue #198): on the old address a hybrid account only takes its results along; the trash stays reachable, since its browser part cannot move.
  const oldAddress = onOldAddress();
  let moveHybridResults = $derived(
    oldAddress && workspaceReady && $storagePolicyStore.storageMode === "hybrid" && page.url.pathname !== "/trash",
  );
  let strayLocalResults = $derived(
    workspaceReady && $storagePolicyStore.storageMode === "all-server" && localResults > 0,
  );
  let hybridWithoutResults = $derived(
    workspaceReady && $storagePolicyStore.storageMode === "hybrid" && localResults === 0,
  );
  // A page of a switched-off app module (issue #219) shows a notice instead.
  let moduleOff = $derived(workspaceReady ? (modulesForPath(page.url.pathname, page.url.search).find((m) => !$moduleOn(m)) ?? null) : null);
  let mustChooseMode = $derived(
    $workspaceStatusStore.state === "needs-choice" && page.url.pathname !== "/unlock",
  );

  function openSwitch(target: StorageMode) {
    requestedModeSwitch.set(target);
  }

  async function refreshLocalResults() {
    try {
      localResults = await localResultCount();
    } catch {
      localResults = 0;
    }
  }

  let isGradeActive = $derived(isGradeActivePath(page.url.pathname, page.url.search));

  // Admins manage users and the server only (issue #58). Teaching routes stay unmounted until the session's role is known, so an admin never renders one or calls its (refusing) endpoints.
  let isAdmin = $derived($isUnlocked && $sessionStore.role === "admin");
  let roleKnown = $derived(!isInitializing || $workspaceStatusStore.state !== "unchecked");
  // Also while an unlocked tab has not yet proven it owns this browser's workspace (openWorkspace pending).
  let ownerPending = $derived($isUnlocked && $workspaceStatusStore.state === "unchecked" && !isPublicPath(page.url.pathname));
  /** Signed-out visitors go to /unlock only from a route that exists: an unknown path shows "not found" (with a sign-in button) instead of a silent sign-in page. */
  const signInRequired = (pathname: string, routeId: string | null) => routeId !== null && !isPublicPath(pathname);
  // A signed-out tab keeps the route unmounted until the redirect to /unlock lands, so no route fires requests without a session (#472).
  let signedOutHold = $derived(!isInitializing && !$isUnlocked && signInRequired(page.url.pathname, page.route.id));
  let holdRoute = $derived(ownerPending || signedOutHold || (!isAdminPath(page.url.pathname) && (!roleKnown || isAdmin)));

  let showFullNav = $derived($isUnlocked && page.url.pathname !== "/unlock");
  let showExamSidebar = $derived(
    showFullNav && !!$examNavContext && page.url.pathname.startsWith(`/exam/${$examNavContext.examId}`),
  );

  /** F1 and "?" open help; both are ignored in text fields ("?" is ordinary in a LaTeX body). */
  function handleGlobalKeydown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target as HTMLElement | null;
    // F1 is not a printable character: while the help panel is open (its search field takes focus on open) it must still close it.
    const closesHelp = event.key === "F1" && get(helpStore).open;
    if (
      !closesHelp &&
      target &&
      (target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.closest(".cm-editor") !== null)
    ) {
      return;
    }
    if (event.key === "F1" || event.key === "?") {
      event.preventDefault();
      toggleHelp();
    }
  }

  registerNavigationGuard();

  onMount(async () => {
    // A student link damaged on its way (encoded "#", changed case) reloads as itself before anything else runs.
    const repaired = studentLinkRepair(new URL(window.location.href));
    if (repaired) {
      window.location.replace(repaired);
      return;
    }
    // Before hygiene, so a violation during boot is still explained.
    registerCspDiagnostics();
    registerHygieneListeners();
    registerWorkspaceSync();
    // Anonymised statistics follow result writes and survive the results (issue #238).
    startStatisticsSync();
    // The manifest in IndexedDB is the source of truth for the mode; this refreshes the localStorage cache the stores booted from before anything routes a request.
    try {
      await loadWorkspace();
    } catch (err) {
      console.error("[layout] could not load the workspace manifest", err);
    }

    let restored = false;
    if (!get(isUnlocked)) {
      restored = await sessionStore.restoreFromSessionStorage();
      if (!restored) {
        restored = await sessionStore.requestKeysFromOtherTabs(300);
      }
    } else {
      restored = true;
    }

    const isLockedInStorage =
      safeLocalStorage.getItem("bg_session_locked") === "true";

    if (restored && get(isUnlocked)) {
      const mode = get(sessionStore).mode;
      // Before routes read: the session must own this browser's workspace, and the account's storage mode comes from the server (lib/db/workspace.ts). Nothing here changes the mode.
      const workspace = await openWorkspace();
      if (__IS_DEMO__) await (await import("#lib/demo/seed")).seedDemo();
      demoLoading = false;
      // Before routes read results: rows still keyed by SHA-256 move to the keyed per-exam HMAC (issue #177).
      if (workspace.state === "ok") await runPseudonymRekey();
      // The local result count follows from the `ok` status (effect below), off the boot path.

      // Keys are back, so release `awaitSessionReady()` routes before the token refresh below (that refresh is about the access cookie, not the vault; `client.ts` handles the race).
      markSessionReady();

      // Only when the access token is unknown or about to lapse: rotating on every reload cost a round trip per load (issue #414); a 401 still refreshes in `client.ts`.
      if ((mode === "hybrid" || mode === "authenticated") && accessRefreshDue()) {
        try {
          await refreshSession();
        } catch (err) {
          // Only a refused session locks; offline (ERR_NETWORK) keeps working on the local keys.
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            await lockSession();
            isInitializing = false;
            return;
          }
        }
      }
    } else if (!get(isUnlocked) && signInRequired(page.url.pathname, page.route.id)) {
      // Every locked session goes through /unlock: keys come from the account sign-in.
      await goto("/unlock");
    }
    isInitializing = false;
    // Releases every route blocked on `awaitSessionReady()`, whether or not the session came back unlocked — routes check `isUnlocked` themselves.
    markSessionReady();
  });

  function triggerOpenBgproj() {
    fileInput?.click();
  }

  async function handleFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    // Lazy: archiveService pulls the unpacker and fflate, which most visits never need.
    if (file && (await (await import("#lib/services/archiveService")).importArchiveInteractively(file))) window.location.href = "/";
  }

  async function handleCloseWorkspace() {
    const { clearWorkspace, confirmWorkspaceClear } = await import("#lib/services/archiveService");
    try {
      if (!(await confirmWorkspaceClear())) return;
      await clearWorkspace();
      await tellUser(translate("workspace.archive.cleared"));
      window.location.href = "/";
    } catch (err) {
      await tellUser(translate("workspace.archive.clearFailed", { message: errorText(err) }), { severity: "error" });
    }
  }

  // The inline script in app.html applied the theme before the first paint; from here on the store keeps <html data-theme> in step with the user's choice and with OS changes while "system" is selected.
  $effect.pre(() => {
    const currentTheme = $theme;
    if (typeof document !== "undefined") {
      untrack(() => applyTheme(currentTheme));
    }
  });

  // app.html ships a static <html lang="en">; keep it truthful so screen readers and browser translation follow the selected language.
  $effect.pre(() => {
    const lang = $locale;
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  });

  // Re-probe the server's version whenever the session unlocks. `refreshBackendVersion` de-duplicates concurrent calls, so the overlap with the onMount call below is harmless.
  $effect.pre(() => {
    const unlocked = $isUnlocked;
    if (typeof window !== "undefined" && unlocked) {
      untrack(() => void refreshBackendVersion());
    }
  });

  $effect.pre(() => {
    const initializing = isInitializing;
    const unlocked = $isUnlocked;
    const pathname = page.url.pathname;
    const routeId = page.route.id;
    if (!initializing && !unlocked && typeof window !== "undefined" && signInRequired(pathname, routeId)) {
      untrack(() => goto("/unlock"));
    }
  });

  // Admins change an account's switches at any time (issue #53): ask again whenever the tab comes back into view, at most every 30 s, so a change shows without signing in again.
  let lastCapabilitiesCheck = 0;
  function recheckCapabilities() {
    if (document.visibilityState !== "visible" || isInitializing) return;
    if (Date.now() - lastCapabilitiesCheck < 30_000) return;
    lastCapabilitiesCheck = Date.now();
    void refreshCapabilities();
  }

  // A sign-in on /unlock opens the workspace without remounting the layout: count again.
  $effect.pre(() => {
    const state = $workspaceStatusStore.state;
    if (state === "ok") untrack(() => void refreshLocalResults());
  });

  // The one guard that keeps admins out of teaching routes (issue #58); the server refuses them anyway.
  $effect.pre(() => {
    const offLimits = isAdmin && !isAdminPath(page.url.pathname);
    if (offLimits && typeof window !== "undefined") untrack(() => goto(ADMIN_HOME, { replaceState: true }));
  });

  // Boot the local LaTeX engine once it is the chosen one (sign-in, or the setting flips), when the page is idle rather than at the first compile.
  $effect.pre(() => {
    const engine = $effectiveLatexStore;
    const state = $workspaceStatusStore.state;
    untrack(() => {
      if (engine === "local" && state === "ok") preloadLocalLatexEngine();
      else cancelLocalLatexEnginePreload();
    });
  });
</script>

<input
  type="file"
  accept={IMPORT_ACCEPT}
  style="display: none"
  bind:this={fileInput}
  onchange={handleFileSelected}
/>

<!-- `.app-main` is the only scroller; an anchor jump, focus() or scrollIntoView can still scroll the overflow:hidden document and leave a gap under the footer. -->
<svelte:window onkeydown={handleGlobalKeydown} onfocus={recheckCapabilities} onscroll={() => (window.scrollX || window.scrollY) && window.scrollTo(0, 0)} />
<svelte:document onvisibilitychange={recheckCapabilities} />

<SessionTimeoutWarning />
<HttpCatModal />
<LatexDownloadProgress />
<PreviewBanner />

<div class="app-layout">
  {#if !showFullNav}
    <AppNavbar variant="minimal" helpUnseen={!$helpSeen} onHelpClick={() => openHelp()} />
  {:else if !isGradeActive || showFocusNav}
    <AppNavbar
      userRole={$sessionStore.role}
      userEmail={$sessionStore.email}
      storageMode={$storagePolicyStore.storageMode}
      latexCompilation={$effectiveLatexStore}
      versionStatus={$versionStatus}
      helpUnseen={!$helpSeen}
      onHelpClick={() => openHelp()}
      onOpenArchive={triggerOpenBgproj}
      onExportArchive={() => (workspaceExportOpen = true)}
      onClearWorkspace={handleCloseWorkspace}
      onLock={lockSession}
    />
  {/if}

  {#if __IS_DEMO__}<DemoStrip />{/if}
  <UpdateNotice />
  <MaintenanceNotice />
  <DomainMoveNotice />
  <PasskeyNudge />
  <LocalLatexNotice />

  {#if $versionStatus === "incompatible"}
    <!-- A differing major version means frontend and backend disagree on the API; saving may fail. Not dismissible, and visible without scrolling. -->
    <Alert severity="danger" title={$t("statusBar.incompatibleTitle")} class="mx-3 mt-2 sm:mx-4">
      {$t("statusBar.incompatibleBody", { app: frontendVersion, server: $backendVersionStore ?? "?" })}
    </Alert>
  {/if}

  {#if interruptedSwitch && workspaceReady && !resumeBannerDismissed}
    <Alert severity="warning" title={$t("storagePolicy.switch.resumeBanner")} class="mx-3 mt-2 sm:mx-4">
      {$t("storagePolicy.switch.resumeBody")}
      {#snippet actions()}
        <Button
          variant="outlined"
          severity="warning"
          size="sm"
          onClick={() => interruptedSwitch && openSwitch(interruptedSwitch.to)}
        >
          {$t("storagePolicy.switch.resumeContinue")}
        </Button>
        <Button variant="text" severity="secondary" size="sm" onClick={() => (resumeBannerDismissed = true)}>
          {$t("storagePolicy.switch.resumeDismiss")}
        </Button>
      {/snippet}
    </Alert>
  {/if}

  {#if strayLocalResults && !interruptedSwitch}
    <Alert severity="warning" title={$t("storagePolicy.switch.strayHeading")} class="mx-3 mt-2 sm:mx-4">
      {$t("storagePolicy.switch.strayBody", { count: localResults })}
      {#snippet actions()}
        <Button variant="outlined" severity="warning" size="sm" onClick={() => openSwitch("all-server")}>
          {$t("storagePolicy.switch.strayUpload")}
        </Button>
      {/snippet}
    </Alert>
  {/if}

  {#if hybridWithoutResults && !hybridHintDismissed}
    <Alert severity="info" class="mx-3 mt-2 sm:mx-4" onDismiss={() => (hybridHintDismissed = true)}>
      {$t("storagePolicy.switch.hybridElsewhere")}
    </Alert>
  {/if}

  {#if workspaceReady}<HeldWritesBanner /><OrphanedResultsNotice />{/if}

  <RejectedWritesNotice />

  {#if $vaultIntegrityStore.count > 0}
    <!-- Not a toast: until unlocked with the right key, affected records render blank, so this stays. -->
    <Alert severity="danger" title={$t("misc.vaultIntegrity.heading")} class="mx-3 mt-2 sm:mx-4">
      {$t("misc.vaultIntegrity.body", {
        count: $vaultIntegrityStore.count,
        kinds: $vaultIntegrityStore.kinds.join(", "),
      })}
      {#snippet actions()}
        <Button variant="outlined" severity="danger" size="sm" onClick={() => lockSession()}>
          {$t("misc.vaultIntegrity.action")}
        </Button>
        <Button variant="text" severity="secondary" size="sm" onClick={() => vaultIntegrityStore.reset()}>
          {$t("misc.vaultIntegrity.dismiss")}
        </Button>
      {/snippet}
    </Alert>
  {/if}

  <div class="app-body">
    {#if showExamSidebar && $examNavContext}
      <ExamSidebar context={$examNavContext} pathname={page.url.pathname} {isGradeActive} />
    {/if}

    <main class="app-main">
      {#if demoLoading}
        <DemoLoading />
      {:else if $workspaceStatusStore.state === "blocked" && page.url.pathname !== "/unlock"}
        <!-- Routes stay unmounted: they would read a vault this session does not own. -->
        <PageShell width="medium" center>
          <WorkspaceBlocked reason={$workspaceStatusStore.reason} />
        </PageShell>
      {:else if moveHybridResults}
        <PageShell width="medium" center>
          <DomainMoveHybridPanel onBackup={() => (workspaceExportOpen = true)} />
        </PageShell>
      {:else if mustChooseMode}
        <!-- No storage mode yet: routes stay unmounted until the account has chosen one (modal below). -->
        <PageShell width="narrow" center>
          <p class="text-center text-sm text-muted">{$t("storagePolicy.choice.waiting")}</p>
        </PageShell>
      {:else if holdRoute}
        <!-- A teaching route while the role is unknown, for an admin, or while signed out (both redirected below). -->
      {:else if moduleOff}
        <ModuleOffNotice name={moduleOff} />
      {:else}
        {@render children?.()}
      {/if}

      <AppFooter
        {frontendVersion}
        versionUrl={$displayVersionUrl}
        backendVersion={$backendVersionStore}
        versionStatus={$versionStatus}
      />
    </main>
  </div>

  {#if showFullNav}
    <NavDrawer userRole={$sessionStore.role} />
  {/if}

  <HelpModal />

  <ShareQuestionHost />

  <StorageChoiceModal isOpen={mustChooseMode} />

  <ModuleQuestionModal active={workspaceReady && !interruptedSwitch && $requestedModeSwitch === null} />
</div>

{#if $switchRunningElsewhere}
  <!-- Another tab is replacing the workspace; anything done here would land in the wrong store. -->
  <div
    class="fixed inset-0 flex items-center justify-center bg-surface-base/90 p-4 backdrop-blur-sm"
    style="z-index: var(--z-modal)"
    role="alertdialog"
    aria-live="assertive"
    aria-label={$t("storagePolicy.workspace.switchElsewhereTitle")}
  >
    <div class="max-w-narrow space-y-2 rounded-xl border border-line bg-surface-raised p-6 text-center shadow-lg">
      <h2 class="text-lg font-semibold text-content">{$t("storagePolicy.workspace.switchElsewhereTitle")}</h2>
      <p class="text-sm text-muted">{$t("storagePolicy.workspace.switchElsewhereBody")}</p>
    </div>
  </div>
{/if}

<!-- The one move dialog: the storage card in /settings and the first-sign-in choice request it. -->
<StorageModeSwitchWizard
  open={$requestedModeSwitch !== null}
  target={$requestedModeSwitch}
  onClose={() => requestedModeSwitch.set(null)}
/>

<ImportConflictModal />
<ArchiveReportModal />
{#if workspaceExportOpen}
  <ExportOptionsModal title={$t("workspace.menu.export")} backup={{}} onClose={() => (workspaceExportOpen = false)} />
{/if}

<!-- Last, so askConfirm/askText/tellUser asked from any dialog above shows on top of it. -->
<AppDialogHost />
