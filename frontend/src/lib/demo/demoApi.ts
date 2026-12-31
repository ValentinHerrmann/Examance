/** The demo's whole backend (issue #608, docs/dev/demo.md): the routes only the demo has, then `memoryApi.ts`, then "not available". */
import { createAccount } from './account';
import { createColleague } from './colleague';
import { createLogos } from './logos';
import { createFakeApi, type FakeApi, type FakeResponse } from './memoryApi';
import { ok, unavailable, type DemoRequest, type DemoRoute, type Row } from './responses';
import { createShares } from './shares';
import { createTrash } from './trash';
import { unavailableRoute } from './unavailable';

/** Reads about other teachers and running services: there are none, so pages show their empty state instead of an error. */
const NOTHING: Record<string, unknown> = {
  '/exams/shared': [],
  '/exam-contributions': [],
  '/exam-contributions/summary': { incoming_pending: 0, pending_by_exam: {} },
  '/exercises/contributions': [],
  '/exercises/contributions/summary': { incoming_pending: 0, pending_by_group: [] },
};

export interface DemoApi {
  memory: FakeApi;
  /** Answers one `/api/v1` request; `path` starts after that prefix. */
  handle(method: string, path: string, body?: Row, headers?: Headers): Promise<FakeResponse>;
}

export function createDemoApi(): DemoApi {
  const memory = createFakeApi();
  const shares = createShares();
  const trash = createTrash(memory);

  /** The exam list's badge counts objections, which only the demo's shares know. */
  const summaries: DemoRoute = ({ verb, parts }) => {
    if (verb !== 'GET' || parts[0] !== 'exams' || parts[1] !== 'summaries') return undefined;
    const rows = memory.handle('GET', '/exams/summaries').body as Row[];
    return ok(rows.map((row) => ({ ...row, open_objection_count: shares.openObjections(row.id) })));
  };
  const nothing: DemoRoute = ({ verb, parts }) => {
    const answer = NOTHING[`/${parts.join('/')}`];
    return verb === 'GET' && answer !== undefined ? ok(answer) : undefined;
  };
  // "Already asked" is remembered on the server only to ask on no other device.
  const asked: DemoRoute = ({ verb, parts }) => (verb === 'POST' && parts.at(-1) === 'share-asked' ? { status: 204 } : undefined);
  const routes: DemoRoute[] = [nothing, unavailableRoute, asked, shares.route, createColleague(memory), createAccount(memory), createLogos(), summaries, trash.route];

  async function handle(method: string, path: string, body: Row = {}, headers = new Headers()): Promise<FakeResponse> {
    const url = new URL(path, 'http://localhost');
    const req: DemoRequest = {
      verb: method.toUpperCase(),
      parts: url.pathname.split('/').filter(Boolean).map(decodeURIComponent),
      query: url.searchParams,
      body,
      headers,
    };
    for (const route of routes) {
      const answer = await route(req);
      if (answer) return answer;
    }
    const seen = memory.state.unhandled.length;
    const answer = trash.run(req, () => memory.handle(req.verb, path, body));
    // Both logs exist for tests; here they would only grow with the tab.
    memory.state.requests.length = 0;
    const unrouted = memory.state.unhandled.length > seen;
    memory.state.unhandled.length = 0;
    return unrouted && req.verb !== 'GET' ? unavailable() : answer;
  }

  return { memory, handle };
}
