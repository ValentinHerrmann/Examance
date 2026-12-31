/** What needs a real server or other people (issue #608): the buttons stay, the last step answers `ERR_DEMO_UNAVAILABLE`. Any other write no demo route knows answers the same (demoApi.ts). */
import { unavailable, type DemoRequest } from './responses';

/** `METHOD /path`, `*` for one path part. Some of these the memory API would pretend to do. */
export const UNAVAILABLE: readonly string[] = [
  // Account
  'PUT /keys/envelopes',
  'GET /user/me/export',
  'POST /user/me/deletion-request',
  'PUT /user/storage-mode',
  'POST /user/purge-server-student-data',
  // Agent access
  'POST /user/agent-tokens',
  'DELETE /user/agent-tokens/*',
  'GET /agent/whoami',
  'GET /agent/envelope',
  // Colleagues' suggestions and updates of copied exercises: the lists they are reached from are empty here
  'GET /exercises/contributions/*',
  'GET /exercises/contributions/*/resources/*',
  'GET /exam-contributions/*',
  'GET /exam-contributions/*/logo',
  'GET /exam-contributions/*/parts/*/resources/*',
  'GET /exercises/groups/*/resync-preview',
  // Compiling runs in the browser here
  'POST /compile/latex/jobs',
];

const matches = (pattern: string[], parts: string[]) =>
  pattern.length === parts.length && pattern.every((part, i) => part === '*' || part === parts[i]);

export function unavailableRoute({ verb, parts }: DemoRequest) {
  const listed = UNAVAILABLE.some((entry) => {
    const [method, path] = entry.split(' ');
    return method === verb && matches(path.split('/').filter(Boolean), parts);
  });
  // Sign-in, passwords, passkeys and the admin pages need a real account; only the session's own calls are answered.
  const account = parts[0] === 'admin' || (parts[0] === 'auth' && !['refresh', 'logout'].includes(parts[1])) || (parts[0] === 'webauthn' && verb !== 'GET');
  return listed || account ? unavailable() : undefined;
}
