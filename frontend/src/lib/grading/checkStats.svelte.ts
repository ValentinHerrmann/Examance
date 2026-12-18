/** The data both tabs of "Check automatic results" read (issue #368): loaded once by the step's layout and refreshed after every item change, so counts and queues follow the teacher's last save. */

import { getContext, setContext } from "svelte";
import { get } from "svelte/store";
import { sessionStore } from "#lib/stores/session";
import { translate } from "#lib/i18n";
import { computeMcVerificationStats, type McVerificationStats } from "./mcVerification";
import { errorText } from "#lib/utils/errorText";

export class CheckStats {
  // Raw: computed by lib/grading, replaced wholesale on every refresh.
  stats = $state.raw<McVerificationStats | null>(null);
  loading = $state(true);
  errorMsg = $state("");
  examId = "";
  #seq = 0;
  /** The exam `stats` belong to: a load for another exam clears them first, so no reader acts on the previous exam's numbers. */
  #loadedFor = "";

  /** Loads the stats of `examId`; an older load that resolves later is dropped. */
  async refresh(): Promise<void> {
    const examId = this.examId;
    if (!examId) return;
    const seq = ++this.#seq;
    if (examId !== this.#loadedFor) {
      this.stats = null;
      this.#loadedFor = examId;
    }
    this.loading = true;
    this.errorMsg = "";
    try {
      const stats = await computeMcVerificationStats(examId, get(sessionStore).sessionKey);
      if (seq === this.#seq) this.stats = stats;
    } catch (err) {
      if (seq !== this.#seq) return;
      console.error("Failed to load the check data:", err);
      this.errorMsg = translate("scanning.verify.loadError", { message: errorText(err) });
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }
}

const KEY = Symbol("checkStats");

export const provideCheckStats = (stats: CheckStats): CheckStats => setContext(KEY, stats);
export const useCheckStats = (): CheckStats => getContext<CheckStats>(KEY);
