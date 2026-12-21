import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STUDENT_SCOPES } from '../bridge/scopes';

const SCOPES_PY = readFileSync(resolve(__dirname, '../../backend/app/services/agent_scopes.py'), 'utf8');

/** The scope strings of the backend's `STUDENT_SCOPES` tuple, resolved through its constants. */
function backendStudentScopes(): string[] {
  const values = new Map([...SCOPES_PY.matchAll(/^([A-Z_]+) = "([^"]+)"$/gm)].map((m) => [m[1], m[2]]));
  const tuple = /^STUDENT_SCOPES = \(([^)]*)\)/m.exec(SCOPES_PY)?.[1] ?? '';
  return tuple.split(',').map((name) => name.trim()).filter(Boolean).map((name) => values.get(name) ?? `unknown ${name}`);
}

describe('bridge STUDENT_SCOPES', () => {
  it('matches the backend list', () => {
    const backend = backendStudentScopes();
    expect(backend.length).toBeGreaterThan(0);
    expect(new Set(STUDENT_SCOPES)).toEqual(new Set(backend));
    expect(STUDENT_SCOPES.size).toBe(backend.length);
  });
});
