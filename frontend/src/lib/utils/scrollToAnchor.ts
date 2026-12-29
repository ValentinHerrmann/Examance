/** Scrolls only `.app-main` to an element of the page, or to the top without one: a native anchor jump also scrolls the document behind the shell. False when the shell or the element is missing. */
export function scrollToAnchor(id: string | null): boolean {
  const main = document.querySelector<HTMLElement>('.app-main');
  if (!main) return false;
  if (id === null) {
    main.scrollTo({ top: 0 });
    return true;
  }
  const target = document.getElementById(id);
  if (!target) return false;
  const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  main.scrollTo({ top: main.scrollTop + target.getBoundingClientRect().top - main.getBoundingClientRect().top - margin });
  return true;
}
