/** Deep copy of plain data; structuredClone throws on Svelte state proxies, a JSON round trip does not. */
export function plainCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T; // NOSONAR
}
