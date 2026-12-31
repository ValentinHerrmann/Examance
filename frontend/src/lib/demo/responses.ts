/** Answers of the demo's own routes, in the shape `memoryApi.ts` uses (issue #608). */
import type { FakeResponse } from './memoryApi';

/** A loosely typed JSON row, like the ones `memoryApi.ts` stores. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are loose JSON like the wire format.
export type Row = Record<string, any>;

/** One request as the demo's routes see it: path parts after `/api/v1`. */
export interface DemoRequest {
  verb: string;
  parts: string[];
  query: URLSearchParams;
  body: Row;
  headers: Headers;
}

/** A demo route answers, or leaves the request to the next one. */
export type DemoRoute = (req: DemoRequest) => FakeResponse | undefined | Promise<FakeResponse | undefined>;

export const DEMO_UNAVAILABLE = 'ERR_DEMO_UNAVAILABLE';

export const ok = (body: unknown = null): FakeResponse => ({ status: 200, body });
export const noContent = (): FakeResponse => ({ status: 204 });
export const fail = (status: number, detail: string, code: string): FakeResponse => ({ status, body: { detail }, headers: { code } });
export const notFound = (detail: string): FakeResponse => fail(404, detail, 'ERR_NOT_FOUND');
export const unavailable = (): FakeResponse => fail(403, 'Not available in the demo.', DEMO_UNAVAILABLE);
