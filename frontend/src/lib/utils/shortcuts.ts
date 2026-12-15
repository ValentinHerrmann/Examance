/** Whether a window keydown may act as a bare single-key shortcut: no modifier (Ctrl+C copies), not typed into a field, no dialog open; a held key only with *allowRepeat*. */
export function isPlainShortcut(e: KeyboardEvent, { allowRepeat = false }: { allowRepeat?: boolean } = {}): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  // A held key never confirms items the teacher has not seen.
  if (e.repeat && !allowRepeat) return false;
  const target = e.target as HTMLElement | null;
  if (target?.closest?.("input, textarea, select") || target?.isContentEditable) return false;
  return !document.querySelector("[aria-modal='true']");
}
