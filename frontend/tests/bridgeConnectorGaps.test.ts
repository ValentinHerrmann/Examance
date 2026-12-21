/** Connector gaps of issue #480: compile_exam needs both read scopes, exam edits never drop graded exercises silently, requests time out, and per-submission tools read one submission. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, ApiError } from '../bridge/api';
import { loadSubmission } from '../bridge/results';
import { loadTarget } from '../bridge/scanAccess';
import { registerCompileTools } from '../bridge/tools/compile';
import { registerExamTools } from '../bridge/tools/exams';
import { defaultRetentionUntil } from '../src/lib/exam/retention';

const EXAM = '22222222-2222-4222-8222-222222222222';
const Q1 = '33333333-3333-4333-8333-333333333333';
const Q2 = '44444444-4444-4444-8444-444444444444';
const SUB = '66666666-6666-4666-8666-666666666666';

type Handler = (args: any) => Promise<{ content: { text: string }[]; isError?: boolean }>;
type Call = { method: string; path: string; body?: any };

function harness(reply: (call: Call) => unknown, scopes: string[], extra: Record<string, unknown> = {}) {
  const tools = new Map<string, Handler>();
  const calls: Call[] = [];
  const record = (method: string) => async (path: string, body?: unknown) => {
    const call = { method, path, body };
    calls.push(call);
    return reply(call);
  };
  const api = { get: record('GET'), post: record('POST'), patch: record('PATCH'), delete: record('DELETE'), requests: 0 };
  const ctx = {
    server: { registerTool: (name: string, _config: unknown, handler: Handler) => tools.set(name, handler) },
    api,
    config: {},
    scopes: new Set(scopes),
    storageMode: 'all-server',
    notice: () => '',
    ...extra,
  } as never;
  registerExamTools(ctx);
  registerCompileTools(ctx, {} as never);
  const run = async (tool: string, args: unknown) => {
    const res = await tools.get(tool)!(args);
    return { isError: res.isError === true, text: res.content[0].text };
  };
  return { run, calls, tools };
}

describe('compile_exam scopes', () => {
  it('is offered only with exercises:read too, since it reads the exercises\' resources', () => {
    expect(harness(() => ({}), ['exams:read']).tools.has('compile_exam')).toBe(false);
    expect(harness(() => ({}), ['exams:read', 'exercises:read']).tools.has('compile_exam')).toBe(true);
  });
});

describe('removing graded exercises from an exam', () => {
  const remote = {
    id: EXAM,
    title: 'Test',
    exercises: [
      { id: Q1, name: 'Q1', question_type: 'free_text', latex_body: 'A \\BE', max_points: 1, order_index: 1 },
      { id: Q2, name: 'Q2', question_type: 'free_text', latex_body: 'B \\BE', max_points: 1, order_index: 2 },
    ],
  };
  const reply = (scores: unknown[]) => (call: Call): unknown => {
    if (call.path.endsWith('/scores')) return scores;
    if (call.path.endsWith('/submissions')) return [{ id: SUB, exam_id: EXAM, version_id: null }];
    return remote;
  };
  const write = ['exams:read', 'exams:write', 'exercises:read'];

  it('refuses when a submission has points on a removed exercise and saves nothing', async () => {
    const { run, calls } = harness(reply([{ submission_id: SUB, exercise_id: Q2 }]), [...write, 'results:read']);
    const res = await run('exam_remove_items', { exam_id: EXAM, ids: [Q2] });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/Q2 already has points/);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('removes an exercise nobody has points on', async () => {
    const { run, calls } = harness(reply([{ submission_id: SUB, exercise_id: Q1 }]), [...write, 'results:read']);
    expect((await run('exam_remove_items', { exam_id: EXAM, ids: [Q2] })).isError).toBe(false);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(true);
  });

  it('warns when results cannot be read', async () => {
    const { run, calls } = harness(reply([]), write);
    const res = await run('exam_set_exercises', { exam_id: EXAM, items: [{ exercise_id: Q1 }] });
    expect(JSON.parse(res.text).warnings).toEqual([expect.stringMatching(/was not checked/)]);
    expect(calls.some((c) => c.path.endsWith('/scores'))).toBe(false);
  });

  it('saves only onto the exam as read, so a teacher\'s edit since is refused instead of lost (#465)', async () => {
    const { run, calls } = harness((call) => (call.method === 'GET' ? { ...remote, updated_at: 't1' } : remote), write);
    expect((await run('exam_set_exercises', { exam_id: EXAM, items: [{ exercise_id: Q1 }] })).isError).toBe(false);
    expect(calls.find((c) => c.method === 'PATCH')?.body.expected_updated_at).toBe('t1');
  });
});

// Regression (#466): the bridge dated new exams with the built-in window, not the server's.
describe('retention date of new exams', () => {
  it('follows the window from whoami for creates and duplicates', async () => {
    const window = { minDays: 0, maxDays: 30 };
    const { run, calls } = harness(() => ({ id: EXAM, title: 'T', exercises: [] }), ['exams:read', 'exams:write', 'exercises:read'], { retentionWindow: window });
    await run('exam_create', { title: 'T' });
    await run('exam_duplicate', { exam_id: EXAM });
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.body.retention_until)).toEqual([defaultRetentionUntil(Date.now(), window), defaultRetentionUntil(Date.now(), window)]);
    expect(posts[0].body.retention_until).not.toBe(defaultRetentionUntil(Date.now()));
  });
});

describe('API requests', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('give up after the timeout instead of hanging the tool', async () => {
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))));
    const api = new Api({ apiUrl: 'https://api.example.test', token: 't', version: '1.0.0' } as never, 20);
    const err = await api.get('/exams').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('ERR_TIMEOUT');
  });
});

describe('loadTarget', () => {
  it('reads the one submission, not the exam\'s whole list', async () => {
    const paths: string[] = [];
    const api = {
      get: async (path: string) => {
        paths.push(path);
        return path.includes('/submissions/') ? { id: SUB, exam_id: EXAM } : { id: EXAM, title: 'T', exercises: [] };
      },
    };
    const { sub } = await loadTarget({ api, scopes: new Set(['scans:read']) } as never, EXAM, SUB);
    expect(sub.id).toBe(SUB);
    expect(paths).toEqual([`/exams/${EXAM}`, `/exams/${EXAM}/submissions/${SUB}`]);
  });
});

// Regression (#480): scores_suggest and results_get fetched the exam's whole submission list on every call.
describe('loadSubmission', () => {
  const OTHER = '77777777-7777-4777-8777-777777777777';
  const harnessApi = () => {
    const paths: string[] = [];
    const api = {
      get: async (path: string) => {
        paths.push(path);
        if (path.endsWith('/submissions')) return [{ id: OTHER, exam_id: EXAM }, { id: SUB, exam_id: EXAM }];
        if (path.includes('/submissions/')) return { id: SUB, exam_id: EXAM };
        throw new ApiError(404, 'ERR_NOT_FOUND', 'gone');
      },
    };
    return { api, paths };
  };

  it('reads the one row with scans:read', async () => {
    const { api, paths } = harnessApi();
    expect((await loadSubmission({ api, scopes: new Set(['results:read', 'scans:read']) } as never, EXAM, SUB)).id).toBe(SUB);
    expect(paths).toEqual([`/exams/${EXAM}/submissions/${SUB}`]);
  });

  it('picks it from the list when only results:read is in effect, since the single row needs scans:read', async () => {
    const { api, paths } = harnessApi();
    expect((await loadSubmission({ api, scopes: new Set(['results:read']) } as never, EXAM, SUB)).id).toBe(SUB);
    expect(paths).toEqual([`/exams/${EXAM}/submissions`]);
    await expect(loadSubmission({ api, scopes: new Set(['results:read']) } as never, EXAM, '88888888-8888-4888-8888-888888888888')).rejects.toThrow(/No submission/);
  });
});
