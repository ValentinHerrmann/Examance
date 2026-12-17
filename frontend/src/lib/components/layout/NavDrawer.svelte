<script lang="ts">
  import { mainNavLinks } from "./mainNav";
  import { moduleOn } from "#lib/modules/modules";
  import { onDestroy, tick, untrack } from "svelte";
  import { page } from "$app/state";
  import { afterNavigate } from "$app/navigation";
  import { faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import type { TranslationKey } from "#lib/i18n/types";
  import { storagePolicyStore, type StorageMode } from "#lib/stores/storagePolicy";
  import { effectiveLatexStore } from "#lib/stores/capabilities";
  import { dataPlaceIcons, latexPlaceIcons } from "#lib/components/storage/placeIcons";
  import { mobileNavOpen, examNavContext } from "#lib/stores/shell";
  import { lockScroll } from "#lib/utils/scrollLock";
  import { trapTab } from "#lib/utils/focusTrap";
  import { Button, Icon } from "#lib/components/ui";
  import { examNavItems } from "./examNavItems";
  import ExamStepBadge from "./ExamStepBadge.svelte";

  /** Navigation drawer below `xl`, opened by the navbar burger. Lists the current exam's steps first (phones have no exam sidebar), then the main links; workspace and account actions stay in the navbar menus. */
  interface Props {
    userRole?: string | null;
  }

  let { userRole = null }: Props = $props();

  // Admins manage users and the server only (issue #58).
  let links = $derived([
    ...mainNavLinks(userRole === "admin", $moduleOn).map((l) => ({ href: l.href, label: $t(l.labelKey) })),
    { href: "/settings", label: $t("nav.settings") },
    ...(userRole === "admin" ? [] : [{ href: "/trash", label: $t("nav.trash") }]),
    { href: "/help", label: $t("help.ui.navLabel") },
  ]);

  // Phones: the navbar has no room for the data and LaTeX indicators (issue #67), so they are listed here.
  const dataKeys: Record<StorageMode, TranslationKey> = { "all-server": "nav.dataServer", hybrid: "nav.dataHybrid" };
  const latexKeys: Record<"local" | "server", TranslationKey> = {
    local: "nav.latexLocalShort",
    server: "nav.latexServerShort",
  };
  let storageMode = $derived($storagePolicyStore.storageMode);

  let currentPath = $derived(page.url.pathname);
  function isActive(href: string) {
    if (href === "/") return currentPath === "/";
    // An exam's own pages belong to the exam list.
    return href === "/exams" ? currentPath.startsWith("/exam") : currentPath.startsWith(href);
  }
  let examItems = $derived($examNavContext ? examNavItems($examNavContext.examId, currentPath, $examNavContext.exam?.digitalGrading, $moduleOn) : []);

  let release: (() => void) | null = null;
  let panel: HTMLElement | undefined = $state();
  let returnFocus: HTMLElement | null = null;
  onDestroy(() => release?.());

  afterNavigate(() => mobileNavOpen.set(false));

  function close() {
    mobileNavOpen.set(false);
  }

  function onKeydown(e: KeyboardEvent) {
    if (!$mobileNavOpen) return;
    if (e.key === "Escape") close();
    else if (panel) trapTab(e, panel);
  }

  const row =
    "flex min-h-11 items-center gap-3 rounded-md px-3 text-base font-medium no-underline";

  $effect.pre(() => {
    const isOpen = $mobileNavOpen;
    if (typeof document === "undefined") return;
    untrack(() => {
      if (isOpen && !release) {
        // Recorded right before focus moves into the drawer (once it renders), so Close returns to the burger.
        returnFocus = document.activeElement as HTMLElement | null;
        release = lockScroll();
        void tick().then(() => panel?.focus({ preventScroll: true }));
      } else if (!isOpen && release) {
        release();
        release = null;
        if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
        returnFocus = null;
      }
    });
  });
</script>

<svelte:window onkeydown={onKeydown} />

{#if $mobileNavOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="fixed inset-0 bg-backdrop xl:hidden" style="z-index: var(--z-dropdown)" onclick={close}>
    <div
      bind:this={panel}
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      class="scroll-pane flex h-full w-[min(20rem,85vw)] outline-none flex-col gap-1 overflow-y-auto bg-surface-raised p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-xl"
      aria-label={$t("nav.menuLabel")}
      onclick={(e) => e.stopPropagation()}
    >
      <div class="flex items-center justify-between px-1 pb-1">
        <span class="px-2 text-lg font-semibold text-content">Examance</span>
        <Button variant="text" severity="secondary" iconOnly icon={faXmark} ariaLabel={$t("nav.closeMenu")} onClick={close} />
      </div>

      <nav class="flex flex-col gap-1" aria-label={$t("nav.menuLabel")}>
      {#if $examNavContext && examItems.length}
        <p class="m-0 truncate px-3 pt-2 pb-1 text-sm font-semibold text-content">
          {$examNavContext.exam?.title || $t("exam.nav.examFallback")}
        </p>
        <ul class="m-0 flex list-none flex-col gap-0.5 p-0">
          {#each examItems as item (item.step)}
            {#if item.branch === "B"}
              <li aria-hidden="true" class="flex items-center gap-2 px-3 py-0.5 text-xs text-muted" title={$t("exam.sidebar.orHint")}>
                <span class="h-px flex-1 bg-line"></span><span>{$t("exam.sidebar.or")}</span><span class="h-px flex-1 bg-line"></span>
              </li>
            {/if}
            <li>
              <a
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                title={item.disabledReason ? $t(item.disabledReason) : item.hintKey ? $t(item.hintKey) : undefined}
                class="{row} {item.active ? 'bg-highlight text-on-highlight' : 'text-content hover:bg-surface-inset'} {item.disabledReason ? 'opacity-50' : ''}"
              >
                <Icon icon={item.icon} class="w-5 text-muted" />
                <span class="min-w-0 flex-1 py-1 leading-tight">
                  {#if item.number}<span class="mr-1 tabular-nums text-muted" title={$t("exam.sidebar.stepNumber", { number: item.number })}>{item.number}</span>{/if}{$t(item.labelKey)}
                </span>
                <ExamStepBadge status={$examNavContext.progress[item.step]} step={item.step} />
              </a>
            </li>
          {/each}
        </ul>
        <hr class="my-2 border-line" />
      {/if}

      <ul class="m-0 flex list-none flex-col gap-0.5 p-0">
        {#each links as link (link.href)}
          <li>
            <a
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              class="{row} {isActive(link.href) ? 'bg-highlight text-on-highlight' : 'text-content hover:bg-surface-inset'}"
            >
              {link.label}
            </a>
          </li>
        {/each}
      </ul>

      {#if userRole !== "admin" && storageMode}
        <hr class="my-2 border-line sm:hidden" />
        <ul class="m-0 flex list-none flex-col gap-0.5 p-0 sm:hidden">
          <li>
            <a href="/settings#storage-policy" class="{row} text-content hover:bg-surface-inset">
              <Icon icon={dataPlaceIcons[storageMode]} class="w-5 text-muted" />
              <span class="min-w-0 flex-1 truncate">{$t("nav.dataLabel")}</span>
              <span class="text-sm font-normal text-muted">{$t(dataKeys[storageMode])}</span>
            </a>
          </li>
          <li>
            <a href="/settings#latex" class="{row} text-content hover:bg-surface-inset">
              <Icon icon={latexPlaceIcons[$effectiveLatexStore]} class="w-5 text-muted" />
              <span class="min-w-0 flex-1 truncate">{$t("nav.latexLabel")}</span>
              <span class="text-sm font-normal text-muted">{$t(latexKeys[$effectiveLatexStore])}</span>
            </a>
          </li>
        </ul>
      {/if}
      </nav>
    </div>
  </div>
{/if}
