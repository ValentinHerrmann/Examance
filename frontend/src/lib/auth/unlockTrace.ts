/** `[unlock] <step> <ms>` lines in the console, so the owner can read a real phone's sign-in timings through remote debugging (docs/dev/fast_reopen.md). Timings only, never a value. */

/** Runs `work` and logs how long it took under `step`; failures are logged with their time too. */
export async function timed<T>(step: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await work();
  } finally {
    console.info(`[unlock] ${step} ${Math.round(performance.now() - started)} ms`);
  }
}
