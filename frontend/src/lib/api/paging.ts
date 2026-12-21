/** Reads every row of a list the server pages by offset (`{ items, total }`), e.g. the admin's accounts and layout reports. */

/** One page of an offset-paged list. */
export interface OffsetPage<T> {
  items: T[];
  total: number;
}

const ATTEMPTS = 3;

/** Every row, read page by page. Pages overlap by one row: when a row was added or removed in front of the read meanwhile, the overlap no longer matches and the read starts over, so no row is listed twice or skipped (#472); the last attempt keeps what it has and drops duplicates. Returns the rows and the last page (for extra fields such as counts). */
export async function readAllPages<P extends OffsetPage<{ id: string }>>(
  fetchPage: (offset: number, limit: number) => Promise<P>,
  pageSize: number,
): Promise<{ items: P['items']; last: P }> {
  for (let attempt = 1; ; attempt++) {
    let last = await fetchPage(0, pageSize);
    const items = [...last.items];
    let shifted = false;
    while (items.length > 0 && items.length < last.total) {
      const anchor = items.at(-1)!.id;
      last = await fetchPage(items.length - 1, pageSize); // NOSONAR: each offset depends on the rows read so far
      if (last.items[0]?.id !== anchor && attempt < ATTEMPTS) {
        shifted = true;
        break;
      }
      const seen = new Set(items.map((row) => row.id));
      const fresh = last.items.filter((row) => !seen.has(row.id));
      if (fresh.length === 0) break;
      items.push(...fresh);
    }
    if (!shifted) return { items, last };
  }
}
