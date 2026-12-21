import { describe, expect, it } from 'vitest';
import { gradeLabelText } from '../src/lib/analytics/gradeLabel';
import { DEFAULT_CUTOFFS_LINEAR_50 } from '../src/lib/analytics/gradingKey';
import { translateIn } from '../src/lib/i18n';

describe('gradeLabelText (#495)', () => {
  // Regression: English pages showed "Sehr gut" … "Ungenügend".
  it('shows the German default labels in the UI language', () => {
    expect(DEFAULT_CUTOFFS_LINEAR_50.map((c) => gradeLabelText(c.label, (key) => translateIn('en', key)))).toEqual(['Very good', 'Good', 'Satisfactory', 'Sufficient', 'Poor', 'Insufficient']);
    expect(DEFAULT_CUTOFFS_LINEAR_50.map((c) => gradeLabelText(c.label, (key) => translateIn('de', key)))).toEqual(DEFAULT_CUTOFFS_LINEAR_50.map((c) => c.label));
  });

  it('keeps a label the teacher chose', () => {
    expect(gradeLabelText('Sehr gut plus', (key) => translateIn('en', key))).toBe('Sehr gut plus');
  });
});
