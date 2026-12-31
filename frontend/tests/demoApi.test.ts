/** The demo's API in the tab (issue #608, docs/dev/demo.md): nothing reaches a server, and every endpoint has an answer. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NEEDS } from '../src/lib/demo/account';
import { demoFetch } from '../src/lib/demo/boot';
import { createDemoApi } from '../src/lib/demo/demoApi';
import type { Row } from '../src/lib/demo/responses';

const EXAM = '11111111-1111-4111-8111-111111111111';
const STUDENT = '22222222-2222-4222-8222-222222222222';

function demo() {
  const real = vi.fn(async () => new Response('from the network'));
  const api = createDemoApi();
  const fetchDemo = demoFetch(api, real as unknown as typeof fetch);
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetchDemo(`/api/v1${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as any), code: res.headers.get('code') };
  };
  return { api, real, fetchDemo, call };
}

beforeEach(() => vi.stubGlobal('location', new URL('https://demo.example.org/exams')));
afterEach(() => vi.unstubAllGlobals());

describe('demo fetch', () => {
  it('answers every /api request itself, whatever host it names', async () => {
    const { fetchDemo, real } = demo();
    for (const url of ['/api/health', '/api/v1/exams', '/api/unknown', 'https://api.examance.de/api/v1/exams']) await fetchDemo(url);
    await fetchDemo(new Request('https://api.examance.de/api/v1/exams', { method: 'POST', body: '{}' }));
    expect(real).not.toHaveBeenCalled();
    await fetchDemo('/example-data/example.json');
    expect(real).toHaveBeenCalledTimes(1);
  });

  it('reads TeX files from the static copy and reports a missing one', async () => {
    const { fetchDemo, real } = demo();
    await fetchDemo('/api/v1/texlive/texmf-dist/a.sty?v=1');
    expect(real).toHaveBeenCalledWith('/demo-tex/texlive/texmf-dist/a.sty');
    // The static host answers an unknown path with the app's page.
    real.mockResolvedValueOnce(new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
    expect((await fetchDemo('/api/v1/texlive/missing.sty')).status).toBe(404);
  });

  it('answers what needs a server with its own error code', async () => {
    const { call } = demo();
    for (const [method, url] of [['POST', '/user/agent-tokens'], ['POST', '/auth/change-password'], ['DELETE', '/admin/users/1'], ['POST', '/no-such-thing']]) {
      expect(await call(method, url, {})).toMatchObject({ status: 403, code: 'ERR_DEMO_UNAVAILABLE' });
    }
  });
});

describe('demo coverage', () => {
  const spec = JSON.parse(readFileSync(path.resolve('../docs/openapi.json'), 'utf8')) as { paths: Record<string, Record<string, unknown>> };
  const reads = Object.entries(spec.paths).filter(([url, methods]) => url.startsWith('/api/v1/') && 'get' in methods).map(([url]) => url.slice('/api/v1'.length));

  it.each(reads)('GET %s has a route', async (url) => {
    const { api } = demo();
    if (/^\/(texlive|latex-assets)\//.test(url)) return;
    const answer = await api.handle('GET', url.replace(/\{\w+\}/g, EXAM));
    expect(JSON.stringify(answer.body ?? '')).not.toContain('No fake route');
  });

  it('knows the app modules of the backend', () => {
    const python = readFileSync(path.resolve('../backend/app/services/app_modules.py'), 'utf8');
    const block = python.slice(python.indexOf('MODULE_NEEDS'), python.indexOf('\n}'));
    const quoted = (line: string) => line.split('"').filter((_, i) => i % 2 === 1);
    const needs = Object.fromEntries(block.split('\n').filter((line) => line.startsWith('    "')).map((line) => [quoted(line)[0], quoted(line).slice(1)]));
    expect(Object.keys(needs).length).toBeGreaterThan(10);
    expect(MODULE_NEEDS).toEqual(needs);
  });
});

describe('demo colleague', () => {
  it('shares complete exercises that can be copied', async () => {
    const { call } = demo();
    const shared = (await call('GET', '/exercises/shared')).body as Row[];
    expect(shared).toHaveLength(3);
    for (const exercise of shared) {
      expect(exercise.latex_body, exercise.name).toBeTruthy();
      expect(exercise.max_points, exercise.name).toBeGreaterThan(0);
      const [copy] = (await call('POST', `/exercises/${exercise.id}/copy`)).body.exercises;
      expect(copy).toMatchObject({ latex_body: exercise.latex_body, question_type: exercise.question_type, correct_answers: exercise.correct_answers });
    }
  });
});

describe('demo trash', () => {
  it('brings a deleted exam back with its students, and never over a live one', async () => {
    const { call } = demo();
    await call('POST', '/exams', { id: EXAM, title: 'Test' });
    await call('POST', `/exams/${EXAM}/students`, { pseudonym_hmac: 'a1', pii_ciphertext_b64: 'AA==', iv_b64: 'AA==', encryption_salt_b64: 'AA==' });
    const before = (await call('GET', `/exams/${EXAM}/students`)).body as Row[];
    expect(before).toHaveLength(1);

    expect((await call('DELETE', `/exams/${EXAM}`)).status).toBe(204);
    expect((await call('GET', `/exams/${EXAM}`)).status).toBe(404);
    const [group] = (await call('GET', '/trash')).body.groups;
    expect((await call('POST', `/trash/${group.group_id}/restore`)).status).toBe(200);
    expect((await call('GET', `/exams/${EXAM}/students`)).body).toEqual(before);
    expect((await call('GET', '/trash')).body.groups).toEqual([]);
  });

  it('forgets a purged entry', async () => {
    const { call } = demo();
    await call('POST', '/exams', { id: EXAM, title: 'Test' });
    await call('DELETE', `/exams/${EXAM}`);
    const [group] = (await call('GET', '/trash')).body.groups;
    expect((await call('DELETE', `/trash/${group.group_id}`)).status).toBeLessThan(300);
    expect((await call('GET', '/trash')).body.groups).toEqual([]);
  });
});

describe('demo result links', () => {
  const lookup = Buffer.from('the secret of the link').toString('base64');
  const SHARE = '33333333-3333-4333-8333-333333333333';
  const share = {
    id: SHARE, student_key: STUDENT, lookup_hash: createHash('sha256').update('the secret of the link').digest('hex'), factor: 'none',
    iv_b64: 'AAAA', ciphertext_b64: 'BBBB', expiry_days: 30, review_until: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const open = (secret: string) => ['POST', `/shares/${SHARE}/open`, { lookup_b64: secret }] as const;

  it('opens only with the secret and takes one objection until the teacher reads it', async () => {
    const { call } = demo();
    expect((await call('POST', `/exams/${EXAM}/shares`, share)).status).toBe(201);
    expect((await call(...open(Buffer.from('another').toString('base64')))).status).toBe(404);
    expect((await call(...open(lookup))).body).toMatchObject({ ciphertext_b64: 'BBBB', review: null });

    const objection = { lookup_b64: lookup, iv_b64: 'CCCC', ciphertext_b64: 'DDDD' };
    expect((await call('POST', `/shares/${SHARE}/review`, objection)).status).toBe(204);
    expect((await call('GET', `/exams/${EXAM}/reviews`)).body).toMatchObject([{ share_id: SHARE, objection_ct_b64: 'DDDD' }]);
    await call('POST', `/exams/${EXAM}/shares/${SHARE}/review/open`);
    expect(await call('POST', `/shares/${SHARE}/review`, objection)).toMatchObject({ status: 409, code: 'ERR_REVIEW_CLOSED' });
    await call('POST', `/exams/${EXAM}/shares/${SHARE}/review/reply`, { iv_b64: 'EEEE', ciphertext_b64: 'FFFF' });
    expect((await call(...open(lookup))).body.review).toMatchObject({ reply_ct_b64: 'FFFF' });
  });

  it('stops working when it is revoked', async () => {
    const { call } = demo();
    await call('POST', `/exams/${EXAM}/shares`, share);
    await call('DELETE', `/exams/${EXAM}/shares/${SHARE}`);
    expect((await call(...open(lookup))).status).toBe(404);
  });
});
