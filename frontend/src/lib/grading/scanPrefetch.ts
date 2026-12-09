/** The next student's sealed scan, fetched while the teacher grades the current one (issue #414): at most one held, ciphertext only, decrypted only when shown. */
import type { SealedScan } from '#lib/repositories/submissionRepository';

type ReadScan = (examId: string, id: string) => Promise<SealedScan | null>;

export class ScanPrefetch {
  #held: { examId: string; id: string; scan: Promise<SealedScan | null> } | null = null;

  constructor(private readonly read: ReadScan) {}

  /** Starts fetching `id`'s scan; whatever else was held is dropped. */
  prefetch(examId: string, id: string): void {
    if (this.#held?.examId === examId && this.#held.id === id) return;
    const scan = this.read(examId, id);
    // A failed fetch is retried by `take`; it must not surface as an unhandled rejection meanwhile.
    scan.catch(() => undefined);
    this.#held = { examId, id, scan };
  }

  /** The held fetch when it is `id`'s (a failed one is read again), else null; either way nothing stays held. */
  take(examId: string, id: string): Promise<SealedScan | null> | null {
    const held = this.#held;
    this.#held = null;
    if (held?.examId !== examId || held.id !== id) return null;
    return held.scan.catch(() => this.read(examId, id));
  }

  /** Drops the held scan (unmount, session lock). */
  clear(): void {
    this.#held = null;
  }

  /** The submission whose scan is held, for tests and checks. */
  get heldId(): string | null {
    return this.#held?.id ?? null;
  }
}
