/** Criterion sheet tools of the connector (#465): a whole new content only on top of the version the agent read. */
import { describe, expect, it } from 'vitest';
import { registerRubricTools } from '../bridge/tools/rubrics';

const SHEET = '55555555-5555-4555-8555-555555555555';

type Handler = (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;
type Call = { method: string; path: string; body?: unknown };

function harness(scopes = ['rubrics:read', 'rubrics:write'], tool = 'rubric_update') {
  const tools = new Map<string, Handler>();
  const calls: Call[] = [];
  const record = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, body });
    return { id: 's1', name: 'Sheet', content: { mode: 'grades' }, updated_at: 't2' };
  };
  const ctx = {
    server: { registerTool: (name: string, _config: unknown, handler: Handler) => tools.set(name, handler) },
    api: { get: record('GET'), post: record('POST'), patch: record('PATCH'), delete: record('DELETE'), requests: 0 },
    config: {},
    scopes: new Set(scopes),
    storageMode: 'all-server',
    notice: () => '',
  } as never;
  registerRubricTools(ctx);
  const run = async (args: unknown) => {
    const res = await tools.get(tool)!(args);
    return { isError: res.isError === true, text: res.content[0].text };
  };
  return { run, calls };
}

describe('rubric_update', () => {
  it('refuses a new content without the updated_at it was read at', async () => {
    const { run, calls } = harness();
    const res = await run({ sheet_id: SHEET, content: { mode: 'grades', sections: [] } });
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it('sends the read timestamp so a sheet changed since is refused by the server', async () => {
    const { run, calls } = harness();
    const res = await run({ sheet_id: SHEET, name: 'New', updated_at: 't1' });
    expect(res.isError).toBe(false);
    expect(calls).toEqual([{ method: 'PATCH', path: `/criterion-sheets/${SHEET}`, body: { name: 'New', expected_updated_at: 't1' } }]);
  });
});

describe('rubric_resync (#477)', () => {
  it('sends the previewed source fingerprint so a source changed since is refused by the server', async () => {
    const { run, calls } = harness(['library:shared'], 'rubric_resync');
    const fp = 'a'.repeat(64);
    expect((await run({ sheet_id: SHEET, source_fingerprint: fp })).isError).toBe(false);
    expect(calls).toEqual([{ method: 'POST', path: `/criterion-sheets/${SHEET}/resync`, body: { force: false, source_fingerprint: fp } }]);
  });
});
