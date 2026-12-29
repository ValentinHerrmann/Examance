<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy, untrack } from "svelte";
  import type { Snippet } from "svelte";
  import { browser } from "$app/env";
  import { afterNavigate } from "$app/navigation";
  import { get } from "svelte/store";
  import { sessionStore } from "#lib/stores/session";
  import type { ExamRecord } from "#lib/db/schema";
  import { examNavContext, examMcState, examChecksState } from "#lib/stores/shell";
  import { featuresStore } from "#lib/stores/capabilities";
  import { examProgress, type ExamProgressInput } from "#lib/exam/examProgress";
  import { mcStatus, printStamps, printStatus } from "#lib/exam/examChecks";
  import { printSettingsOf } from "#lib/exam/printLayout";
  import { loadExamHeader } from "#lib/exam/examHeader";
  import { watchExamChanges, type ExamWatch } from "#lib/stores/examChanges";
  import { checksAfterRead, checksRevision } from "#lib/exam/examChecksService";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { isGradeActivePath } from "#lib/stores/navigationStore";

  interface Props {
    params?: Record<string, string>;
    children?: Snippet;
  }

  let { children }: Props = $props();

  let examId = $derived(page.params.id || "");
  let pathname = $derived(page.url.pathname);
  // Derived, so only a new key (unlock, lock) reloads, not every other session-store update.
  let sessionKey = $derived($sessionStore.sessionKey);

  // Raw: the record is handed to examNavContext, which must not receive a proxy.
  let exam: ExamRecord | null = $state.raw(null);
  let submissionCount = $state(0);
  let loaded = $state(false);
  // Raw: handed to the store like the record. Each count is read on its own, so a failed read drops only its badge.
  let counts: ExamProgressInput = $state.raw({});

  const guard = createLoadGuard();
  let loadedFor = "";
  /** At most one sidebar reload per this gap while writes go on (grading autosaves every few seconds); a page change flushes a pending one. */
  const SIDEBAR_RELOAD_GAP_MS = 15_000;
  /** Outside changes (objections, agent suggestions, delivery bounces, other tabs) announce nothing here: a page change or tab return reloads data older than this. */
  const SIDEBAR_STALE_MS = 60_000;
  let watch: ExamWatch | null = null;

  // Moving to another exam page shows a pending change at once, and outside changes once the data is a minute old.
  afterNavigate(() => watch?.flush());

  function onVisibilityChange() {
    if (document.visibilityState === "visible") watch?.flush();
  }

  /** Loads the sidebar's data; a newer load (another exam, a later write) wins. Runs on entry, after a write (`examChanges`, issue #414) and on a revisit of stale data. */
  async function loadHeader(id: string) {
    const stale = guard.begin();
    const revision = checksRevision(id);
    const data = await loadExamHeader(id, get(sessionStore).sessionKey, { resultDelivery: !!get(featuresStore).result_delivery });
    if (stale() || id !== examId) return;
    watch?.loaded();
    exam = data.exam;
    submissionCount = data.submissionCount;
    counts = data.counts;
    loaded = true;
    examChecksState.set({ examId: id, checks: checksAfterRead(id, data.checks, revision), stamps: data.stamps });
    examMcState.set(data.mc ? { examId: id, ...data.mc } : null);
  }

  onDestroy(() => examNavContext.set(null));

  let isGradeActive = $derived(isGradeActivePath(pathname, page.url.search));

  // Once per exam (and per unlock), then again after a write to this exam or on a revisit of stale data.
  $effect.pre(() => {
    const id = examId;
    const key = sessionKey;
    if (!browser || !id || !key) return;
    return untrack(() => {
      if (loadedFor !== id) {
        // Another exam: its predecessor's data goes at once.
        loadedFor = id;
        exam = null;
        submissionCount = 0;
        counts = {};
        loaded = false;
      }
      void loadHeader(id);
      watch = watchExamChanges(id, () => void loadHeader(id), { minGapMs: SIDEBAR_RELOAD_GAP_MS, staleAfterMs: SIDEBAR_STALE_MS });
      return () => {
        watch?.stop();
        watch = null;
      };
    });
  });

  // The sidebar and the phone drawer live in the app shell (so they do not scroll with the page); this layout only tells them which exam is open.
  $effect.pre(() => {
    const id = examId;
    const current = exam;
    const count = submissionCount;
    const input = counts;
    const ready = loaded;
    const mc = $examMcState;
    const cs = $examChecksState;
    if (browser && id) {
      const checks = cs?.examId === id ? cs.checks : null;
      const progress = examProgress({
        ...input,
        mc: mc && mc.examId === id ? mcStatus(mc, checks) : undefined,
        print: cs && cs.examId === id && cs.stamps ? printStatus(cs.checks, printStamps(cs.stamps.content, cs.stamps.students, current ? printSettingsOf(current) : undefined), current?.printMode, cs.stamps.large) : undefined,
      });
      untrack(() => examNavContext.set({ examId: id, exam: current && current.id === id ? current : null, submissionCount: count, loaded: ready, progress }));
    }
  });
</script>

<svelte:document onvisibilitychange={onVisibilityChange} />

<!-- Size container (columns follow `@3xl:` container variants, not the viewport). The grade page fills the space above the footer; other pages grow so the main area scrolls. -->
<div class="@container flex w-full min-w-0 flex-col {isGradeActive ? 'min-h-0 flex-1' : 'grow'}">
  <!-- Keyed: SvelteKit reuses pages across ids, so another exam remounts them instead of keeping (and writing to) the old one's state (issue #464). -->
  {#key examId}{@render children?.()}{/key}
</div>
