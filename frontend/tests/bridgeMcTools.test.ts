/** The connector's MC tools (issue #378): MC questions are saved with the answer key the editor reads from the LaTeX, variants and new versions keep their kind, and exam MC blocks can be kept and changed. */
import { describe, expect, it } from 'vitest';
import { registerExerciseTools } from '../bridge/tools/exercises';
import { registerExamTools } from '../bridge/tools/exams';
import { draftPenalty, MC_DEFAULT_PENALTY } from '../src/lib/exercise-library/exerciseDraft';
import { DEFAULT_MC_GROUP_SCORING_TEXT } from '../src/lib/exam/mcGroupStaging';

const MC_BODY = String.raw`Wie viel ist $2+2$?

\LoesungMulti[2]{
  \multi{3}
  \Lmulti{4}
}`;
const EX = '11111111-1111-4111-8111-111111111111';
const EXAM = '22222222-2222-4222-8222-222222222222';
const Q1 = '33333333-3333-4333-8333-333333333333';
const Q2 = '44444444-4444-4444-8444-444444444444';
const BLOCK = '55555555-5555-4555-8555-555555555555';

type Handler = (args: any) => Promise<{ content: { text: string }[]; isError?: boolean }>;
type Call = { method: string; path: string; body?: any };

/** Registers the tools against a recording API whose answers come from *reply*. */
function harness(reply: (call: Call) => unknown, scopes = ['exercises:read', 'exercises:write', 'exams:read', 'exams:write']) {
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
  } as never;
  registerExerciseTools(ctx);
  registerExamTools(ctx);
  const run = async (tool: string, args: unknown) => {
    const res = await tools.get(tool)!(args);
    return { isError: res.isError === true, text: res.content[0].text };
  };
  return { run, calls, tools };
}

/** The server's answer to an exercise write: the body back, points counted from the LaTeX as `parse_exercise_score` does. */
function stored(body: any, extra: Record<string, unknown> = {}) {
  const points = (String(body.latex_body ?? '').match(/\\Lmulti\b/g) ?? []).length;
  return { id: EX, version: 1, max_points: points, ...body, ...extra };
}

describe('exercise_create', () => {
  it('saves an MC question with the answer key read from its LaTeX and the default deduction', async () => {
    const { run, calls } = harness((call) => stored(call.body));
    const res = await run('exercise_create', { name: 'Addition', latex_body: MC_BODY, question_type: 'mc' });
    expect(res.isError).toBe(false);
    const body = calls[0].body;
    expect(body.question_type).toBe('mc');
    expect(body.correct_answers).toEqual({ options: ['3', '4'], correct: [1] });
    expect(body.penalty).toBe(MC_DEFAULT_PENALTY);
    expect(JSON.parse(res.text)).toMatchObject({ question_type: 'mc', answer_key: { correct: [1] } });
  });

  it('refuses an MC question without a correct option or with one option', async () => {
    const { run, calls } = harness((call) => stored(call.body));
    const none = await run('exercise_create', { name: 'x', latex_body: String.raw`Q \LoesungMulti{\multi{a}\multi{b}}`, question_type: 'mc' });
    expect(none).toMatchObject({ isError: true, text: expect.stringMatching(/correct/) });
    const one = await run('exercise_create', { name: 'x', latex_body: String.raw`Q \LoesungMulti{\Lmulti{a}}`, question_type: 'mc' });
    expect(one).toMatchObject({ isError: true, text: expect.stringMatching(/at least 2/) });
    expect(calls).toHaveLength(0);
  });

  it('refuses a second block or an option outside the block, which the scan reader would number but the key would miss', async () => {
    const { run, calls } = harness((call) => stored(call.body));
    const two = await run('exercise_create', { name: 'x', latex_body: String.raw`Q \LoesungMulti{\multi{a}\Lmulti{b}} \LoesungMulti{\multi{c}\Lmulti{d}}`, question_type: 'mc' });
    expect(two).toMatchObject({ isError: true, text: expect.stringMatching(/exactly one block/) });
    const outside = await run('exercise_create', { name: 'x', latex_body: String.raw`Q \LoesungMulti{\multi{a}\Lmulti{b}} \multi{c}`, question_type: 'mc' });
    expect(outside.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('warns when a free-text exercise carries MC options and refuses a deduction on it', async () => {
    const { run } = harness((call) => stored(call.body));
    const res = await run('exercise_create', { name: 'x', latex_body: MC_BODY });
    expect(JSON.parse(res.text).warnings[0]).toMatch(/question_type "mc"/);
    expect((await run('exercise_create', { name: 'x', latex_body: 'Q \\BE', penalty: 1 })).isError).toBe(true);
  });
});

describe('exercise_create_variant', () => {
  it('keeps an MC group multiple choice and stores the new key (it once turned the variant into free text)', async () => {
    const base = stored({ name: 'Addition', latex_body: MC_BODY, question_type: 'mc', correct_answers: { options: ['3', '4'], correct: [1] }, penalty: 0 });
    const variant = String.raw`Wie viel ist $3+3$? \LoesungMulti{\Lmulti{6}\multi{5}}`;
    const { run, calls } = harness((call) => {
      if (call.method === 'GET') return base;
      if (call.method === 'POST') return { ...base, id: Q1, latex_body: variant, variant_key: 'B' };
      return { ...base, id: Q1, latex_body: variant, ...call.body };
    });
    const res = await run('exercise_create_variant', { exercise_id: EX, variant_key: 'B', latex_body: variant });
    expect(res.isError).toBe(false);
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toEqual({ correct_answers: { options: ['6', '5'], correct: [0] } });
    expect(JSON.parse(res.text).question_type).toBe('mc');
  });
});

describe('exercise_update', () => {
  it('sends the kind, the key from the new LaTeX and keeps a deduction of 0', async () => {
    const old = stored({ name: 'Addition', latex_body: MC_BODY, question_type: 'mc', correct_answers: { options: ['3', '4'], correct: [1] }, penalty: 0 });
    const body = String.raw`Q \LoesungMulti{\Lmulti{a}\Lmulti{b}\multi{c}}`;
    const { run, calls } = harness((call) => (call.method === 'GET' ? old : stored({ ...old, ...call.body })));
    const res = await run('exercise_update', { exercise_id: EX, latex_body: body });
    expect(res.isError).toBe(false);
    expect(calls[1]).toMatchObject({ method: 'POST', body: { latex_body: body, question_type: 'mc', correct_answers: { options: ['a', 'b', 'c'], correct: [0, 1] }, penalty: 0 } });
  });

  it('turns a free-text exercise into an MC question', async () => {
    const old = stored({ name: 'x', latex_body: MC_BODY, question_type: 'free_text', penalty: 0 });
    const { run, calls } = harness((call) => (call.method === 'GET' ? old : stored({ ...old, ...call.body })));
    await run('exercise_update', { exercise_id: EX, question_type: 'mc' });
    expect(calls[1].body).toEqual({ question_type: 'mc', correct_answers: { options: ['3', '4'], correct: [1] }, penalty: MC_DEFAULT_PENALTY });
  });

  it('changes only the name without reading the answer key', async () => {
    const { run, calls } = harness((call) => stored({ name: 'y', latex_body: 'Q \\BE', ...call.body }));
    await run('exercise_update', { exercise_id: EX, name: 'y' });
    expect(calls).toEqual([{ method: 'POST', path: `/exercises/${EX}/new-version`, body: { name: 'y' } }]);
  });
});

describe('scopes', () => {
  it('offers the tools that read before they write only with the read scopes', () => {
    const { tools } = harness(() => ({}), ['exercises:write', 'exams:write']);
    expect([...tools.keys()]).toEqual(expect.arrayContaining(['exercise_create', 'exam_create', 'exam_update']));
    for (const name of ['exercise_create_variant', 'exercise_update', 'exam_set_exercises', 'exam_add_items', 'exam_update_mc_block', 'exam_add_version', 'exam_remove_version']) expect(tools.has(name)).toBe(false);
  });
});

describe('exam MC blocks', () => {
  const remote = {
    id: EXAM,
    title: 'Test',
    exercises: [
      { id: Q1, name: 'Q1', question_type: 'mc', latex_body: MC_BODY, max_points: 1, penalty: 0.5, mc_group_id: BLOCK, sub_index: 1, order_index: 1 },
      { id: Q2, name: 'Q2', question_type: 'free_text', latex_body: 'Erkläre. \\BE', max_points: 1, order_index: 2 },
    ],
    mc_groups: [{ id: BLOCK, title: 'Grundlagen', scoring_text: 'Pro Kreuz 1BE', member_ids: [Q1], order_index: 1 }],
  };
  const patchOf = (calls: Call[]) => calls.find((c) => c.method === 'PATCH')!.body;

  it('changes a block in place and keeps its id', async () => {
    const { run, calls } = harness(() => remote);
    const res = await run('exam_update_mc_block', { exam_id: EXAM, mc_block_id: BLOCK, title: 'Bruchrechnen' });
    expect(res.isError).toBe(false);
    expect(patchOf(calls).mc_groups).toEqual([expect.objectContaining({ id: BLOCK, title: 'Bruchrechnen', scoring_text: 'Pro Kreuz 1BE' })]);
  });

  it('keeps a listed block when the list is replaced, and a new block gets the app defaults', async () => {
    const { run, calls } = harness(() => remote);
    await run('exam_set_exercises', { exam_id: EXAM, items: [{ exercise_id: Q2 }, { mc_group: { id: BLOCK } }] });
    expect(patchOf(calls).mc_groups).toEqual([expect.objectContaining({ id: BLOCK, order_index: 2 })]);

    const fresh = harness(() => ({ ...remote, mc_groups: [], exercises: remote.exercises.map((e) => ({ ...e, mc_group_id: undefined })) }));
    const res = await fresh.run('exam_set_exercises', { exam_id: EXAM, items: [{ mc_group: { exercise_ids: [Q1, Q2] } }] });
    expect(patchOf(fresh.calls).mc_groups[0]).toMatchObject({ title: 'Grundlagen', scoring_text: DEFAULT_MC_GROUP_SCORING_TEXT });
    expect(JSON.parse(res.text).warnings).toEqual([expect.stringMatching(/Q2 is not a multiple-choice question/)]);
  });

  it('refuses an exercise twice and an unknown block', async () => {
    const { run } = harness(() => remote);
    expect((await run('exam_set_exercises', { exam_id: EXAM, items: [{ exercise_id: Q2 }, { exercise_id: Q2 }] })).text).toMatch(/twice/);
    expect((await run('exam_update_mc_block', { exam_id: EXAM, mc_block_id: Q2, title: 'x' })).text).toMatch(/no MC block/);
  });

  it('moves what is already in the version instead of refusing it', async () => {
    const { run, calls } = harness(() => remote);
    expect((await run('exam_add_items', { exam_id: EXAM, items: [{ mc_group: { id: BLOCK } }], position: 2 })).isError).toBe(false);
    expect(patchOf(calls).mc_groups).toEqual([expect.objectContaining({ id: BLOCK, order_index: 2 })]);

    const into = harness(() => remote);
    expect((await into.run('exam_update_mc_block', { exam_id: EXAM, mc_block_id: BLOCK, exercise_ids: [Q1, Q2] })).isError).toBe(false);
    expect(patchOf(into.calls).exercise_links).toHaveLength(2);
    expect(patchOf(into.calls).exercise_links.every((l: any) => l.mc_group_id === BLOCK)).toBe(true);
  });

  it('warns only about blocks the edit made or changed, also when their scoring text does not match the deduction', async () => {
    const mixed = { ...remote, exercises: [{ ...remote.exercises[0], penalty: 0 }, { ...remote.exercises[1], mc_group_id: BLOCK, sub_index: 2 }], mc_groups: [{ ...remote.mc_groups[0], scoring_text: DEFAULT_MC_GROUP_SCORING_TEXT, member_ids: [Q1, Q2] }] };
    const untouched = harness(() => mixed);
    expect(JSON.parse((await untouched.run('exam_update_mc_block', { exam_id: EXAM, mc_block_id: BLOCK, title: 'Neu' })).text).warnings).toBeUndefined();
    const changed = harness(() => mixed);
    const warnings = JSON.parse((await changed.run('exam_update_mc_block', { exam_id: EXAM, mc_block_id: BLOCK, exercise_ids: [Q2, Q1] })).text).warnings;
    expect(warnings).toEqual([expect.stringMatching(/Q2 is not a multiple-choice question/), expect.stringMatching(/Q1 deducts 0: give a scoring_text/)]);
  });
});

describe('draftPenalty', () => {
  it('keeps an MC question without negative marking at 0 (the editor reset it to 0.5)', () => {
    expect(draftPenalty({ questionType: 'mc', penalty: 0 })).toBe(0);
    expect(draftPenalty({ questionType: 'mc', penalty: 1 })).toBe(1);
    expect(draftPenalty({ questionType: 'free_text', penalty: 0 })).toBe(MC_DEFAULT_PENALTY);
    expect(draftPenalty(null)).toBe(MC_DEFAULT_PENALTY);
  });
});
