// `npm run build:demo` (issue #608, docs/dev/demo.md): the app without any backend. No PUBLIC_API_URL, no agent connector, no related origins.
import { spawnSync } from 'node:child_process';

const env = { ...process.env, PUBLIC_DEMO: '1' };
const steps = ['fetch-demo-tex.mjs', 'build.mjs', 'preview-branding.mjs', 'generate-csp-headers.mjs build', 'verify-csp-headers.mjs build'];

for (const step of steps) {
  const [script, ...args] = step.split(' ');
  const { status } = spawnSync(process.execPath, [`scripts/${script}`, ...args], { stdio: 'inherit', env });
  if (status !== 0) process.exit(status ?? 1);
}
