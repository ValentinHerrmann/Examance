/** Svelte action: shows the first of *labels* (longest first) that fits the element's width, re-checked when the element resizes; the last one is left to CSS truncation. */
export function fitLabel(node: HTMLElement, labels: readonly string[]) {
  let current = labels;
  const fit = () => {
    for (const label of current) {
      node.textContent = label;
      if (node.scrollWidth <= node.clientWidth) return;
    }
  };
  const observer = new ResizeObserver(fit);
  observer.observe(node.parentElement ?? node);
  fit();
  return {
    update(next: readonly string[]) {
      current = next;
      fit();
    },
    destroy: () => observer.disconnect(),
  };
}
