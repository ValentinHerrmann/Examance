/** The system note of a proposal closed because its exam was erased (#475) is matched by text, so both sides must spell it alike. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXAM_ERASED_NOTE } from '../src/lib/api/examContributions';

describe('EXAM_ERASED_NOTE', () => {
  it('matches the backend constant', () => {
    const py = readFileSync(resolve(__dirname, '../../backend/app/services/exam_contributions.py'), 'utf8');
    expect(/^EXAM_ERASED_NOTE = "([^"]+)"$/m.exec(py)?.[1]).toBe(EXAM_ERASED_NOTE);
  });
});
