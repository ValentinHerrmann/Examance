<script lang="ts">
  // An exercise pass (issue #236, docs/dev/grading_by_exercise.md): one exercise (or part) for every student in the exam's order, from the beginning or the first open one, run through the one grading flow `GradingSession`; at the end it offers the next exercise with open students.
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faFlagCheckered } from "@fortawesome/free-solid-svg-icons";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { gradingPassOrder, nextOpenIndex, nextOpenUnit, objectionPassOrder, passUnits, type PassKind, type PassUnit } from "#lib/grading/exercisePass";
  import { loadPassData, type PassData } from "#lib/grading/exercisePassLoad";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { REST_KEY } from "#lib/grading/partScores";
  import { exercisePassHref, fullReviewStartHref, gradingStartHref, reviewsHref } from "#lib/utils/links";
  import { t, translate } from "#lib/i18n";
  import { Alert, HeroDialog, Spinner } from "#lib/components/ui";
  import GradingSession, { type GradingScope } from "./GradingSession.svelte";
  import ExercisePassBar from "./ExercisePassBar.svelte";
  import PassNextButton from "./PassNextButton.svelte";
  import PassAgentNote from "./PassAgentNote.svelte";
  import { agentUnitPart } from "#lib/grading/agentSuggestions";

  interface Props {
    examId: string;
    exerciseId: string;
    byPart: boolean;
    /** The part to walk with `byPart`; empty = the first one with open students. */
    partKey: string;
    kind: PassKind;
    /** A student to open first. */
    start: string;
    /** Open at the first student who still needs the unit, else at the beginning. */
    ungraded: boolean;
  }

  let { examId, exerciseId, byPart, partKey, kind, start, ungraded }: Props = $props();

  // Raw: loaded records, handed on unchanged.
  let data = $state.raw<PassData | null>(null);
  let exercise = $state.raw<ExerciseRecord | null>(null);
  let scope = $state.raw<GradingScope | null>(null);
  let errorMsg = $state("");
  /** The unit chosen at mount, also when nothing is open (then there is no scope). */
  let chosen = $state.raw<PassUnit | null>(null);
  let session: ReturnType<typeof GradingSession> | undefined = $state();
  let ended = $state<{ next: PassUnit | null; remaining: number } | null>(null);

  /** Who the pass walks and who of them is open; an objection pass walks only the open objections. */
  const passOrder = (d: PassData, ex: ExerciseRecord, unit: PassUnit): { order: string[]; open: string[] } => {
    if (kind === "grade") return gradingPassOrder(examId, ex, unit, d.studentsOf(ex.id));
    const order = objectionPassOrder(unit, d.objections ?? []);
    return { order, open: order };
  };

  /** Every unit of the exam in this pass's mode, in exam order. */
  const allUnits = (d: PassData) => d.exercises.flatMap((ex) => passUnits(ex, byPart));
  const exerciseOf = (d: PassData, unit: PassUnit) => d.exercises.find((ex) => ex.id === unit.exerciseId);
  const openCount = (d: PassData) => (unit: PassUnit) => {
    const ex = exerciseOf(d, unit);
    return ex ? passOrder(d, ex, unit).open.length : 0;
  };

  async function load(): Promise<PassData> {
    return loadPassData(examId, get(sessionStore).sessionKey, kind === "objections");
  }

  onMount(async () => {
    await awaitSessionReady();
    if (!get(isUnlocked)) {
      await goto("/unlock");
      return;
    }
    try {
      const d = await load();
      const ex = d.exercises.find((e) => e.id === exerciseId);
      if (!ex) throw new Error(translate("grading.pass.notFound"));
      const units = passUnits(ex, byPart);
      if (units.length === 0) throw new Error(translate("grading.pass.notFound"));
      const unit = units.find((u) => u.partKey === partKey) ?? units.find((u) => openCount(d)(u) > 0) ?? units[0];
      const { order, open } = passOrder(d, ex, unit);
      // A student asked for opens in place, also when already done; else the first open one or the beginning.
      const asked = start ? order.indexOf(start) : -1;
      const firstOpen = ungraded ? nextOpenIndex(order, new Set(open), -1) : 0;
      const startIndex = asked >= 0 ? asked : Math.max(0, firstOpen);
      data = d;
      exercise = ex;
      chosen = unit;
      if (order.length === 0) {
        await finish(unit);
        return;
      }
      scope = { order, open: kind === "objections" ? null : open, startIndex, unit, onDone: () => void finish(unit) };
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    }
  });

  /** The pass is through: fresh counts decide what comes next (students skipped stay open). */
  async function finish(unit: PassUnit) {
    try {
      const d = await load();
      data = d;
      ended = { next: nextOpenUnit(allUnits(d), unit, openCount(d)), remaining: openCount(d)(unit) };
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    }
  }

  function unitLabel(unit: PassUnit): string {
    const ex = data ? exerciseOf(data, unit) : undefined;
    if (!ex) return "";
    if (unit.partKey === null) return exerciseTag(ex);
    if (unit.partKey === REST_KEY) return `${exerciseTag(ex)} ${translate("grading.stepper.rest")}`;
    return `${exerciseTag(ex)}\u00a0${unit.partKey})`;
  }

  let current = $derived(scope?.unit ?? chosen);
  // An objection pass starts from Review → Objections and returns there.
  let backHref = $derived(kind === "objections" ? reviewsHref(examId) : gradingStartHref(examId));
  let nextHref = $derived(ended?.next ? exercisePassHref(examId, ended.next.exerciseId, { whole: !byPart, part: ended.next.partKey ?? undefined, objections: kind === "objections", ungraded: true }) : null);
  let againHref = $derived(current ? exercisePassHref(examId, current.exerciseId, { whole: !byPart, part: current.partKey ?? undefined, objections: kind === "objections", ungraded: true }) : null);

  /** The end dialog: the next exercise first, else the students skipped here, else the overview and the full review. */
  let endDialog = $derived.by(() => {
    if (!ended) return null;
    const overview = { label: kind === "objections" ? $t("grading.pass.toObjections") : $t("grading.pass.toOverview"), href: backHref };
    if (nextHref && ended.next) {
      const exercise = unitLabel(ended.next);
      const body = ended.remaining > 0 ? $t("grading.pass.doneRemaining", { count: ended.remaining }) : $t("grading.pass.doneNext", { exercise });
      return { body, primary: { label: $t("grading.pass.continueWith", { exercise }), href: nextHref }, secondary: overview };
    }
    if (ended.remaining > 0 && againHref) return { body: $t("grading.pass.doneRemaining", { count: ended.remaining }), primary: { label: $t("grading.pass.again", { count: ended.remaining }), href: againHref }, secondary: overview };
    const body = kind === "objections" ? $t("grading.pass.doneAllObjections") : $t("grading.pass.doneAll");
    return { body, primary: overview, secondary: { label: $t("grading.pass.toFullReview"), href: fullReviewStartHref(examId) } };
  });
</script>

{#if errorMsg}
  <Alert severity="danger" class="m-3">{errorMsg}</Alert>
{:else if scope && exercise}
  <GradingSession bind:this={session} {examId} {scope} {backHref}>
    {#snippet lead()}
      <ExercisePassBar {examId} exercise={exercise!} unit={scope!.unit} {kind} {ungraded} />
    {/snippet}
    {#snippet next()}
      <PassNextButton exerciseId={exercise!.id} part={agentUnitPart(exercise!, scope!.unit.partKey)} onConfirmNext={() => void session?.confirmAndNext()} />
    {/snippet}
    {#snippet note()}
      <PassAgentNote exerciseId={exercise!.id} part={agentUnitPart(exercise!, scope!.unit.partKey)} />
    {/snippet}
  </GradingSession>
{:else if !ended}
  <div class="p-12 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("grading.pass.loading")}</div>
{/if}

{#if endDialog && current}
  <HeroDialog open icon={faFlagCheckered} tone="info" title={$t("grading.pass.doneTitle", { exercise: unitLabel(current) })} body={endDialog.body} primary={endDialog.primary} secondary={endDialog.secondary} />
{/if}
