/** An invented colleague's shared exercises (issue #608), from the library of the documentation's demo instance. */
import type { ApiSchemas } from '#lib/api/schemas';
import { parseExerciseScore, type FakeApi } from './memoryApi';
import { notFound, ok, type DemoRoute } from './responses';
import { SHARED_EXERCISES } from './sharedLibrary';

const EMAIL = 's.yilmaz@gymnasium-example.de';
const SHARED_AT = '2026-11-20T15:30:00.000Z';

/** Fixed ids, so a link to a shared exercise still works after a restart. */
const idOf = (kind: 'e' | 'a', index: number) => `${kind === 'e' ? 'e' : 'a'}0000000-0000-4000-8000-00000000000${index + 1}`;

const shared: ApiSchemas['SharedExerciseResponse'][] = SHARED_EXERCISES.map((ex, index) => ({
  id: idOf('e', index),
  exercise_group_id: idOf('a', index),
  name: ex.name,
  topic_tag: ex.topic,
  grade: ex.grade,
  subject: ex.subject,
  latex_body: ex.latex,
  max_points: parseExerciseScore(ex.latex),
  version: 1,
  variant_key: null,
  question_type: ex.answers ? 'mc' : 'free_text',
  correct_answers: ex.answers,
  penalty: ex.answers ? 0.5 : 0,
  latex_title: false,
  shared_at: SHARED_AT,
  shared_by_email: EMAIL,
  network: null,
}));

export function createColleague(api: FakeApi): DemoRoute {
  return ({ verb, parts, query }) => {
    if (parts[0] !== 'exercises') return undefined;
    if (verb === 'GET' && parts[1] === 'shared') {
      const offset = Number(query.get('offset') ?? 0);
      return ok(shared.slice(offset, offset + Number(query.get('limit') ?? shared.length)));
    }
    const source = shared.find((ex) => ex.id === parts[1]);
    if (!source) return undefined;
    if (verb === 'POST' && parts[2] === 'copy') {
      const { name, topic_tag, grade, subject, latex_body, question_type, correct_answers, penalty } = source;
      const copy = api.handle('POST', '/exercises', { name, topic_tag, grade, subject, latex_body, question_type, correct_answers, penalty }).body as ApiSchemas['ExerciseResponse'];
      return { status: 201, body: { group_id: copy.exercise_group_id, exercises: [copy] } };
    }
    if (verb === 'GET' && !parts[2]) return ok(source);
    return verb === 'GET' && parts[2] === 'resources' ? ok([]) : notFound('Exercise not found');
  };
}
