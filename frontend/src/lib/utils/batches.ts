/** Runs `fn` over `items` in batches of `size`: each batch in parallel, the batches one after another, so a long list never opens one request per item at once. Rejects with the first failure; results keep the input order. */
export async function mapInBatches<T, R>(items: readonly T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn)))); // NOSONAR: bounded batches, one after another
  }
  return out;
}
