<script lang="ts">
  /** Loads an Artemis course's quizzes and their results (issue #443) for the collected-score import; reading needs no admin switch. */
  import { t } from "#lib/i18n";
  import { Button, Checkbox } from "#lib/components/ui";
  import ArtemisConnect from "#lib/components/lms/ArtemisConnect.svelte";
  import { artemisErrorText, fetchArtemisQuizzes, fetchArtemisScores, type ArtemisCourse, type ArtemisQuiz, type ArtemisScore } from "#lib/api/integrations";
  import { formatDate } from "#lib/utils/format";
  import { quizDate } from "#lib/gradebook/collectedImport";

  interface Props {
    onLoaded: (course: ArtemisCourse, quizzes: ArtemisQuiz[], scores: ArtemisScore[][]) => void;
  }

  let { onLoaded }: Props = $props();

  let course = $state.raw<ArtemisCourse | null>(null);
  let quizzes = $state.raw<ArtemisQuiz[] | null>(null);
  let chosen = $state<Record<number, boolean>>({});
  let busy = $state(false);
  let error = $state("");

  const quizLabel = (q: ArtemisQuiz) => [q.title, quizDate(q) && formatDate(quizDate(q))].filter(Boolean).join(" · ");
  let picked = $derived((quizzes ?? []).filter((q) => chosen[q.id]));

  async function run(work: () => Promise<void>) {
    busy = true;
    error = "";
    try {
      await work();
    } catch (err) {
      error = `${$t("collected.importScores.loadFailed")} ${artemisErrorText(err)}`.trim();
    } finally {
      busy = false;
    }
  }

  const loadQuizzes = () =>
    run(async () => {
      if (!course) return;
      const loaded = (await fetchArtemisQuizzes(course)).sort((a, b) => quizDate(a).localeCompare(quizDate(b)));
      // Every box starts bound to false: binding undefined to Checkbox's fallback prop throws and crashes the page.
      chosen = Object.fromEntries(loaded.map((q) => [q.id, false]));
      quizzes = loaded;
    });

  const loadScores = () =>
    run(async () => {
      if (!course) return;
      const c = course;
      const scores: ArtemisScore[][] = [];
      for (const q of picked) scores.push(await fetchArtemisScores(c, q.id)); // NOSONAR: one request after another, kind to the Artemis server
      onLoaded(c, picked, scores);
    });
</script>

<div class="flex flex-col gap-3">
  <ArtemisConnect bind:course disabled={busy} />
  <div><Button variant="outlined" loading={busy && !quizzes} disabled={!course || busy} onClick={loadQuizzes}>{$t("collected.importScores.loadQuizzes")}</Button></div>
  {#if quizzes}
    {#if !quizzes.length}
      <p class="m-0 text-sm text-muted">{$t("collected.importScores.noQuizzes")}</p>
    {:else}
      <p class="m-0 text-sm text-muted">{$t("collected.importScores.quizzesHint")}</p>
      <ul class="m-0 flex max-h-60 list-none flex-col gap-1 overflow-auto p-0">
        {#each quizzes as q (q.id)}
          <li><Checkbox bind:checked={chosen[q.id]} label={quizLabel(q)} /></li>
        {/each}
      </ul>
      <div><Button loading={busy} disabled={!picked.length || busy} onClick={loadScores}>{$t("collected.importScores.loadScores", { count: picked.length })}</Button></div>
    {/if}
  {/if}
  {#if error}<p class="m-0 text-sm text-danger-fg" role="alert">{error}</p>{/if}
</div>
