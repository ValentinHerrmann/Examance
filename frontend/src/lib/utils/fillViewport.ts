/** The page's bottom padding (on PageShell's root, `mx-auto w-full`) plus the footer below it in `.app-main`. */
function bottomChrome(node: HTMLElement, main: HTMLElement): number {
  const footer = main.querySelector<HTMLElement>(':scope > footer')?.offsetHeight ?? 0;
  const shell = node.closest<HTMLElement>('.mx-auto.w-full');
  const pad = shell ? Number.parseFloat(getComputedStyle(shell).paddingBottom) || 0 : 0;
  return footer + pad;
}

/**
 * Svelte action: sizes an element to the height left in `.app-main` below its top edge, minus the siblings that follow it,
 * the page's bottom padding and the footer (issue #212). Notices that appear above or below then shrink the element instead
 * of making the page scroll. Re-measures on resize and whenever the parent's or the main area's size changes.
 * With `cap`, it sets only the max-height, so short content stays short and long content scrolls inside the element.
 * With `sticky`, it instead sets a sticky element's height to the space between its on-screen top and the bottom of `.app-main` (re-measured on scroll), so its bottom edge sits at the screen bottom before and after it sticks, however little it holds (capped by the start view and the tallest sibling).
 */
export function fillViewport(node: HTMLElement, options: { min?: number; sticky?: boolean; cap?: boolean } = {}) {
  let min = options.min ?? 352;
  let sticky = options.sticky ?? false;
  let cap = options.cap ?? false;
  const main = node.closest<HTMLElement>('.app-main');
  if (!main) return {};

  const measure = () => {
    if (sticky) {
      measureSticky();
      return;
    }
    const mainTop = main.getBoundingClientRect().top;
    const top = node.getBoundingClientRect().top - mainTop + main.scrollTop;
    let below = 0;
    for (let el = node.nextElementSibling; el; el = el.nextElementSibling) below += (el as HTMLElement).offsetHeight;
    const gap = Number.parseFloat(getComputedStyle(node.parentElement ?? node).rowGap) || 0;
    if (node.nextElementSibling) below += gap * countSiblingsAfter(node);
    const next = Math.max(min, Math.floor(main.clientHeight - top - below - bottomChrome(node, main)));
    if (cap) {
      if (node.style.maxHeight !== `${next}px`) node.style.maxHeight = `${next}px`;
      // Whatever the sums above miss (margins, borders of wrappers) would leave the page a sliver to scroll; take it off the box.
      const over = main.scrollHeight - main.clientHeight;
      if (over > 0 && next > min) {
        node.style.maxHeight = `${Math.max(min, next - over)}px`;
        // Overflow the box doesn't cause (a stray positioned element) must not shrink it, or a gap opens below.
        if (main.scrollHeight - main.clientHeight >= over) node.style.maxHeight = `${next}px`;
      }
    } else if (Math.abs(node.offsetHeight - next) > 1) node.style.height = `${next}px`;
  };

  const measureSticky = () => {
    const offset = Number.parseFloat(getComputedStyle(node).top) || 0;
    const box = main.getBoundingClientRect();
    const bottom = box.top + main.clientHeight - offset;
    const visible = bottom - Math.max(node.getBoundingClientRect().top, box.top + offset);
    // Never taller than the start view or the tallest sibling, or the growing column would lengthen the page as it scrolls.
    const parentTop = (node.parentElement ?? node).getBoundingClientRect().top + main.scrollTop;
    let tallest = 0;
    for (const el of node.parentElement?.children ?? []) if (el !== node) tallest = Math.max(tallest, (el as HTMLElement).offsetHeight);
    const startView = bottom - parentTop - bottomChrome(node, main);
    const next = Math.floor(Math.max(0, Math.min(visible, Math.max(startView, tallest))));
    if (Math.abs(node.offsetHeight - next) > 1) node.style.height = `${next}px`;
  };

  let frame = 0;
  const schedule = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(main);
  if (node.parentElement) observer.observe(node.parentElement);
  window.addEventListener('resize', schedule);
  main.addEventListener('scroll', schedule, { passive: true });
  measure();

  return {
    update(next: { min?: number; sticky?: boolean; cap?: boolean } = {}) {
      min = next.min ?? 352;
      sticky = next.sticky ?? false;
      cap = next.cap ?? false;
      schedule();
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      main.removeEventListener('scroll', schedule);
    },
  };
}

function countSiblingsAfter(node: Element): number {
  let n = 0;
  for (let el = node.nextElementSibling; el; el = el.nextElementSibling) n++;
  return n;
}
