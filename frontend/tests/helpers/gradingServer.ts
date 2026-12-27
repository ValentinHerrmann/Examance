/** In-memory stand-in for the server's grading endpoints: score rows with their compare-and-set, the submission upsert and the total. */
import { SCORE_CODEC, openRecord, sealRecord } from '../../src/lib/crypto/recordCodec';
import type { ExerciseScoreRecord } from '../../src/lib/db/schema';
import { scoreFromApi, scoreToApi } from '../../src/lib/repositories/resultMapping';

type Row = { id: string; submission_id: string; exercise_id: string; payload_ciphertext_b64?: string; payload_iv_b64?: string; updated_at: string };
type Item = Partial<Row> & { exercise_id: string; if_payload_iv_b64?: string | null };
type Body = Record<string, unknown>;

const failure = (status: number, code: string) => Object.assign(new Error(code), { status, code });

export function gradingServer(key: () => CryptoKey) {
  const rows = new Map<string, Row>();
  const submissions = new Map<string, Body>();
  const log: string[] = [];
  let down = 0;
  let loseAnswer = 0;

  const parse = (path: string) => /^\/exams\/[^/]+(?:\/submissions(?:\/([^/?]+))?)?(?:\/(scores|score))?(?:\/([^/?]+))?/.exec(path)!;
  const rowsOf = (sub?: string) => [...rows.values()].filter((r) => sub === undefined || r.submission_id === sub).map((r) => ({ ...r }));

  /** The stored row is neither the one the writer read nor this very write. */
  function isChanged(sub: string, item: Item): boolean {
    const iv = rows.get(`${sub}:${item.exercise_id}`)?.payload_iv_b64;
    return 'if_payload_iv_b64' in item && iv !== (item.if_payload_iv_b64 ?? undefined) && (iv === undefined || iv !== item.payload_iv_b64);
  }

  function putScores(sub: string, items: Item[]) {
    if (items.some((item) => isChanged(sub, item))) throw failure(412, 'ERR_SCORES_CHANGED');
    for (const item of items) {
      const at = `${sub}:${item.exercise_id}`;
      if (!rows.has(at) && !item.payload_ciphertext_b64 && 'if_payload_iv_b64' in item) continue;
      rows.set(at, { id: rows.get(at)?.id ?? item.id ?? at, submission_id: sub, exercise_id: item.exercise_id, payload_ciphertext_b64: item.payload_ciphertext_b64, payload_iv_b64: item.payload_iv_b64, updated_at: '' });
    }
  }

  function upsert(body: Body) {
    const old = submissions.get(body.id as string) ?? {};
    const iv = old.annotation_iv_b64 ?? null;
    if ('if_annotation_iv_b64' in body && body.if_annotation_iv_b64 !== iv) throw failure(412, 'ERR_ANNOTATIONS_CHANGED');
    const layer = body.annotation_iv_b64 ? { annotation_ciphertext_b64: body.annotation_ciphertext_b64, annotation_iv_b64: body.annotation_iv_b64 } : {};
    submissions.set(body.id as string, { ...old, id: body.id, pseudonym_hmac: 'a', pseudonym_version: 2, ...layer, ...(body.total_score == null ? {} : { total_score: body.total_score }) });
  }

  /** One request; a server that is down refuses writes, a lost answer comes after the work is done. */
  async function send(method: string, path: string, work: () => unknown) {
    log.push(`${method} ${path}`);
    if (down > 0 && method !== 'GET') {
      down--;
      throw failure(503, 'ERR_UNAVAILABLE');
    }
    const answer = await work();
    if (loseAnswer > 0 && method !== 'GET') {
      loseAnswer--;
      throw failure(0, 'ERR_NETWORK');
    }
    return answer;
  }

  const api = {
    get: (path: string) =>
      send('GET', path, (): unknown => {
        const [, sub, scores] = parse(path);
        const list = scores ? rowsOf(sub) : [...submissions.values()];
        return sub && !scores ? { ...submissions.get(sub) } : list;
      }),
    put: (path: string, body: { scores: Item[] }) => send('PUT', path, () => putScores(parse(path)[1], body.scores)),
    post: (path: string, body: Body) => send('POST', path, () => upsert(body)),
    patch: (path: string, body: Body) => send('PATCH', path, () => Object.assign(submissions.get(parse(path)[1])!, body)),
    delete: (path: string) => send('DELETE', path, () => rows.delete(`${parse(path)[1]}:${parse(path)[3]}`)),
  };

  return {
    api,
    submissions,
    log,
    /** The next *n* writes are refused as unavailable. */
    fail: (n: number) => (down = n),
    /** The next *n* writes land, but their answer is lost. */
    loseAnswers: (n: number) => (loseAnswer = n),
    /** Another device stores this row. */
    async store(row: Partial<ExerciseScoreRecord> & { submissionId: string; exerciseId: string }) {
      const sealed = await sealRecord({ id: crypto.randomUUID(), ...row } as ExerciseScoreRecord, key(), SCORE_CODEC);
      putScores(row.submissionId, [scoreToApi(sealed)]);
    },
    async points(sub: string): Promise<Record<string, number | null | undefined>> {
      const open = await Promise.all(rowsOf(sub).map((r) => openRecord(scoreFromApi(r), key(), SCORE_CODEC)));
      return Object.fromEntries(open.map((r) => [r.exerciseId, r.score]));
    },
  };
}
