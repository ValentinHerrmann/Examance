<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { page } from "$app/state";
  import { faRotateRight, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { httpErrorStore } from "#lib/stores/httpErrorStore";
  import { isUnlocked } from "#lib/stores/session";
  import { studentPageOf } from "#lib/sharing/studentPage";
  import { t, translate } from "#lib/i18n";
  import { Button, Icon, PageShell } from "#lib/components/ui";

  let status = $derived(page.status || 404);
  let message = $derived(page.error?.message || translate("dashboard.error.notFound"));
  // Students have no account: no cat dialog, no way into the app, only a reload that keeps their link.
  let student = $derived(studentPageOf(page.url.pathname) !== null);

  onMount(() => {
    if (!student) httpErrorStore.showError(status, message);
  });

  $effect.pre(() => {
    const s = status;
    const m = message;
    if (typeof window === "undefined" || !s || student) return;
    untrack(() => httpErrorStore.showError(s, m));
  });
</script>

<PageShell width="form" class="grow">
  <div class="flex flex-col items-center gap-4 py-12 text-center">
    <span
      class="flex size-14 items-center justify-center rounded-xl border border-line-strong text-2xl text-primary"
      aria-hidden="true"
    >
      <Icon icon={faTriangleExclamation} />
    </span>
    {#if student}
      <h1 class="m-0 text-2xl font-normal text-content">{$t("sharing.studentPage.loadFailedTitle")}</h1>
      <p class="m-0 max-w-prose text-muted">{$t("sharing.studentPage.loadFailedBody")}</p>
      <Button icon={faRotateRight} onClick={() => window.location.reload()}>{$t("sharing.studentPage.reload")}</Button>
      {#if page.error?.ref}
        <p class="m-0 max-w-prose break-all text-xs text-subtle">{$t("sharing.studentPage.reference", { ref: `${status} ${page.error.ref}` })}</p>
      {/if}
    {:else}
      <h1 class="m-0 text-2xl font-normal text-content">
        {$t("dashboard.error.title", { status })}
      </h1>
      <p class="m-0 max-w-prose text-muted">{message}</p>
      {#if $isUnlocked}
        <Button href="/exams">{$t("dashboard.error.returnButton")}</Button>
      {:else}
        <Button href="/unlock">{$t("dashboard.error.signIn")}</Button>
      {/if}
    {/if}
  </div>
</PageShell>
