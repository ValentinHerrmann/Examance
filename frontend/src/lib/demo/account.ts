/** The demo account (issue #608): what it may do, its app modules and its other settings. */
import type { ApiSchemas } from '#lib/api/schemas';
import type { FakeApi } from './memoryApi';
import { noContent, ok, type DemoRoute, type Row } from './responses';

/** `MODULE_NEEDS` of `backend/app/services/app_modules.py`, compared with it in tests/demoApi.test.ts. */
export const MODULE_NEEDS: Record<string, string[]> = {
  courses: [],
  gradebook: ['courses'],
  participation: ['courses'],
  collected_grades: ['gradebook'],
  seating_plans: ['courses'],
  criterion_sheets: [],
  sheet_planning: ['criterion_sheets', 'courses'],
  team_signup: ['sheet_planning'],
  grading: [],
  analytics: ['grading'],
  scans: ['grading'],
  omr: ['scans'],
  onscreen_grading: ['scans'],
  result_sharing: [],
  objections: ['result_sharing', 'onscreen_grading'],
  exam_timer: [],
};

const FEATURES = {
  server_results: true,
  // Compiling on the server needs a server; the browser engine does it here.
  server_latex: false,
  exercise_sharing: true,
  result_delivery: true,
  result_mail: true,
  result_bounces: false,
  training_donation: false,
};

export function createAccount(api: FakeApi): DemoRoute {
  const choices: Record<string, boolean> = {};
  const settings: Row = { sharing_paused: false, share_new_exercises: false, share_new_exams: false, review_mail: null };

  /** On unless switched off itself or missing something it needs. */
  const enabled = (name: string): boolean => (choices[name] ?? true) && MODULE_NEEDS[name].every(enabled);

  function modules(): ApiSchemas['ModuleState'][] {
    return Object.entries(MODULE_NEEDS).map(([name, needs]) => ({
      name,
      parent: needs[0] ?? null,
      needs,
      blocked: false,
      choice: choices[name] ?? null,
      enabled: enabled(name),
    }));
  }

  const capabilities = () => ({
    ...(api.handle('GET', '/user/capabilities').body as Row),
    ...settings,
    allowed_storage_modes: ['all-server'],
    features: FEATURES,
    modules: modules(),
    modules_question: false,
  });

  return ({ verb, parts, body }) => {
    const [area, action] = parts;
    // The pause switch and the remembered answers to "share new exercises / exams?".
    if (verb === 'PUT' && action === 'sharing' && parts[2] === 'pause') {
      settings.sharing_paused = Boolean(body.paused);
      return noContent();
    }
    if (verb === 'PUT' && action === 'sharing' && parts[2] === 'default') {
      Object.assign(settings, body);
      return noContent();
    }
    if (area !== 'user') return undefined;
    if (verb === 'PUT' && action === 'modules') Object.assign(choices, body.choices);
    else if (verb === 'PUT' && action === 'review-mail') settings.review_mail = body.review_mail ?? null;
    else if (verb === 'PUT' && ['grading-controls-side', 'grading-scratch-out', 'roster-reminder', 'preview-drawn-pages'].includes(action)) api.handle(verb, `/user/${action}`, body);
    else if (action !== 'capabilities' && !(action === 'modules' && parts[2] === 'snooze')) return undefined;
    return ok(capabilities());
  };
}
