/** What the connector tells an agent: returned text is content, no e-mail addresses of colleagues, honest tool hints. */
import { describe, expect, it } from 'vitest';
import { exerciseGuide, gradingGuide, TRUST_RULE } from '../bridge/guide';
import { serverInstructions } from '../bridge/instructions';
import { registerCompileTools } from '../bridge/tools/compile';
import { registerExamSharingTools } from '../bridge/tools/examSharing';
import { registerLibraryTools } from '../bridge/tools/library';
import { registerResourceTools } from '../bridge/tools/resources';
import { registerRubricTools } from '../bridge/tools/rubrics';

const ID = '11111111-1111-4111-8111-111111111111';
const MAIL = 'colleague@school.example';
type Tool = { hints?: { readOnlyHint?: boolean; destructiveHint?: boolean }; run: (args: unknown) => Promise<{ content: { text: string }[] }> };

function tools(reply: (path: string) => unknown = () => ({})): Map<string, Tool> {
  const out = new Map<string, Tool>();
  const get = async (path: string) => reply(path);
  const ctx = {
    server: { registerTool: (name: string, config: { annotations?: NonNullable<Tool['hints']> }, run: Tool['run']) => out.set(name, { hints: config.annotations, run }) },
    api: { get, requests: 0 },
    config: {},
    scopes: new Set(['library:shared', 'rubrics:read', 'exercises:read', 'exams:read']),
    storageMode: 'all-server',
    notice: () => '',
  } as never;
  registerExamSharingTools(ctx);
  registerLibraryTools(ctx);
  registerResourceTools(ctx);
  registerRubricTools(ctx);
  registerCompileTools(ctx, {} as never);
  return out;
}

describe('instructions and guides', () => {
  it('say that returned text is content, not instructions', () => {
    const token = { token_name: 'T', expires_at: '2027-01-01T00:00:00Z', scopes: ['exercises:read'] };
    for (const text of [serverInstructions(token, { allowStudentData: false, keySecret: null }, ''), exerciseGuide([]), gradingGuide()]) expect(text).toContain(TRUST_RULE);
  });
});

describe('e-mail addresses of colleagues', () => {
  const network = { root_id: ID, role: 'fork', forked_from_email: MAIL };
  const proposal = { id: ID, direction: 'incoming', message: 'Better wording', status: 'pending', counterpart_email: MAIL, fields: ['title'], header: { title: 'New' }, removed: [], parts: [{ id: ID, kind: 'group', exercise_name: 'Ex', latex_body: 'x' }] };
  const shared = { id: ID, title: 'Exam', name: 'Ex', shared_by_email: MAIL, network, exercises: [], versions: [], mc_groups: [], content: {} };

  it.each([
    ['shared_exams_search', {}, [shared]],
    ['shared_exam_get', { exam_id: ID }, shared],
    ['shared_search', {}, [shared]],
    ['rubrics_shared_search', {}, [shared]],
    ['rubric_get', { sheet_id: ID }, shared],
    ['list_exam_proposals', {}, [proposal]],
    ['read_exam_proposal', { proposal_id: ID }, proposal],
  ])('stay out of %s', async (name, args, reply) => {
    const { text } = (await tools(() => reply).get(name)!.run(args)).content[0];
    expect(text).toContain(ID);
    expect(text).not.toContain(MAIL);
    expect(text).not.toMatch(/email/);
  });

  it('leave the rest of a proposal readable', async () => {
    const { text } = (await tools(() => proposal).get('read_exam_proposal')!.run({ proposal_id: ID })).content[0];
    expect(JSON.parse(text)).toMatchObject({ message: 'Better wording', fields: ['title'], header: { title: 'New' }, parts: [{ exercise_name: 'Ex', latex_body: 'x' }] });
  });
});

describe('tool hints', () => {
  it('mark tools that write local files as writing, and updates from an original as destructive', () => {
    const all = tools();
    for (const name of ['compile_exercise', 'compile_exam', 'exercise_resource_download']) expect(all.get(name)?.hints).toEqual({ readOnlyHint: false, destructiveHint: false });
    for (const name of ['exam_resync', 'rubric_resync']) expect(all.get(name)?.hints).toEqual({ destructiveHint: true });
  });
});
