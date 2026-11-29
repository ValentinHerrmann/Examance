// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import ExamSummary from '../../src/lib/components/exam/ExamSummary.svelte';
import { translate } from '../../src/lib/i18n';
import type { ExamRecord, ExerciseRecord } from '../../src/lib/db/schema';

afterEach(() => cleanup());

const exam = {
  id: 'exam-1',
  title: 'Schulaufgabe',
  versions: [
    { id: 'va', kind: 'group', label: 'A', orderIndex: 0, pageBreaks: null },
    { id: 'vb', kind: 'group', label: 'B', orderIndex: 1, pageBreaks: null },
  ],
} as unknown as ExamRecord;

const link = (versionId: string, title: string) => ({ id: 'ex-1', title, versionId, orderIndex: 0 }) as unknown as ExerciseRecord;

describe('ExamSummary with several versions', () => {
  // Regression: one exercise linked in A and B repeated its key in a single list and crashed the page (each_key_duplicate).
  it('lists each version separately without duplicate keys', () => {
    render(ExamSummary, { exam, exercises: { status: 'ready', value: [link('va', 'Shared'), link('vb', 'Shared')] } });
    expect(screen.getByText(translate('versions.group', { label: 'A' }))).toBeTruthy();
    expect(screen.getByText(translate('versions.group', { label: 'B' }))).toBeTruthy();
    expect(screen.getAllByText('Shared')).toHaveLength(2);
  });
});
