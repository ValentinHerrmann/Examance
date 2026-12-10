<script lang="ts">
  // The class link where one student per team signs up their team (issue #434, docs/dev/team_signup.md): public, no session. The link fragment never reaches the server; names are decrypted only here.
  import { onMount } from "svelte";
  import { ApiError } from "#lib/api/client";
  import { openSignupLink, submitSignupTeam } from "#lib/api/teamSignups";
  import { t, translate } from "#lib/i18n";
  import { Alert, Spinner } from "#lib/components/ui";
  import AuthCard from "#lib/components/unlock/AuthCard.svelte";
  import TeamSignupForm from "#lib/components/signup/TeamSignupForm.svelte";
  import { sanitizeHeader, type SignupHeader, type SignupStudent } from "#lib/gradebook/teamSignup";
  import { lookupSecret, parseShareFragment, type ShareLink } from "#lib/sharing/shareCrypto";
  import { openSignup, sealSignup, signupContentKey } from "#lib/sharing/signupCrypto";
  import { formatDate } from "#lib/utils/format";

  type Phase = "loading" | "form" | "done" | "error";

  let phase = $state<Phase>("loading");
  let message = $state("");
  let header = $state.raw<SignupHeader | null>(null);
  let taken = $state.raw<ReadonlySet<string>>(new Set());
  let codesRequired = $state(false);
  let expiresAt = $state("");
  let busy = $state(false);
  let error = $state("");
  let codeError = $state("");
  let submitted = $state.raw<SignupStudent[]>([]);
  let link: ShareLink | null = null;
  let lookup: Uint8Array | null = null;
  let contentKey: Uint8Array | null = null;

  const fail = (key: "signup.notFound" | "signup.failed" | "signup.invalid") => {
    phase = "error";
    message = translate(key);
  };

  async function load(): Promise<boolean> {
    if (!link || !lookup || !contentKey) return false;
    try {
      const res = await openSignupLink(link.shareId, lookup);
      header = sanitizeHeader(await openSignup(link.shareId, contentKey, "header", res.header));
      if (!header) {
        fail("signup.failed");
        return false;
      }
      taken = new Set(res.taken);
      codesRequired = res.codesRequired;
      expiresAt = res.expiresAt;
      return true;
    } catch (err) {
      fail(err instanceof ApiError && err.status === 404 ? "signup.notFound" : "signup.failed");
      return false;
    }
  }

  onMount(async () => {
    link = parseShareFragment(window.location.hash);
    if (!link) return fail("signup.invalid");
    lookup = await lookupSecret(link);
    contentKey = await signupContentKey(link);
    if (await load()) phase = "form";
  });

  async function submit(team: { members: SignupStudent[]; topic: string; note: string; code: string }) {
    if (!link || !lookup || !contentKey) return;
    busy = true;
    error = "";
    codeError = "";
    try {
      const id = crypto.randomUUID();
      const handles = team.members.map((m) => m.h);
      const sealed = await sealSignup(link.shareId, contentKey, id, { members: handles, topic: team.topic || undefined, note: team.note || undefined });
      await submitSignupTeam(link.shareId, lookup, { id, members: handles, code: codesRequired ? team.code : null, sealed });
      submitted = team.members;
      phase = "done";
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      if (code === "ERR_SIGNUP_CODE") codeError = translate("signup.wrongCode");
      else if (code === "ERR_SIGNUP_TAKEN") {
        error = translate("signup.taken");
        await load();
      } else if (code === "ERR_SIGNUP_SIZE") error = translate("signup.size");
      else if (err instanceof ApiError && err.status === 404) fail("signup.notFound");
      else error = translate("signup.failed");
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <title>{$t("signup.pageTitle")}</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthCard title={header?.title || $t("signup.pageTitle")} subtitle={phase === "error" ? undefined : header?.courseTitle || undefined}>
  {#if phase === "loading"}
    <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("signup.loading")}</div>
  {:else if phase === "error"}
    <Alert severity="danger">{message}</Alert>
  {:else if phase === "done"}
    <Alert severity="success" title={$t("signup.doneTitle")}>
      <p class="m-0">{$t("signup.done")}</p>
      <ul class="m-0 mt-2 ps-5">{#each submitted as m (m.h)}<li>{m.name}</li>{/each}</ul>
    </Alert>
  {:else if header}
    <TeamSignupForm {header} {taken} {codesRequired} {busy} {error} {codeError} onSubmit={submit} />
  {/if}
  {#if expiresAt && phase === "form"}
    <p class="m-0 mt-5 text-sm text-muted">{$t("signup.expires", { date: formatDate(expiresAt) })}</p>
  {/if}
  <p class="m-0 mt-2 text-xs text-subtle">{$t("signup.privacy")}</p>
</AuthCard>
