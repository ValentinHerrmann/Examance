/** Folds a peeked panel `graceMs` after a committed change; any further interaction holds it open (issue #358). */
export function createPeekTimer(onFold: () => void, graceMs = 1000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hold = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    /** A filter value was committed (select change, pill click, search Enter or blur), never a keystroke. */
    commit() {
      hold();
      timer = setTimeout(() => {
        timer = undefined;
        onFold();
      }, graceMs);
    },
    hold,
  };
}
