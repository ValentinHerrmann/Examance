// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import ResultsOnlyNotice from '../../src/lib/components/exam/ResultsOnlyNotice.svelte';
import { translate } from '../../src/lib/i18n';

afterEach(cleanup);

const exercises = [{ name: 'Pendel', codeWithheld: true }, { name: 'Welle' }];
const hidden = translate('examSharing.notice.hiddenWithheld', { names: 'Pendel' });

it('names the exercises that keep others from seeing a shared exam', () => {
  expect(render(ResultsOnlyNotice, { exercises, shared: true }).container.textContent).toContain(hidden);
  cleanup();
  expect(render(ResultsOnlyNotice, { exercises }).container.textContent).not.toContain(hidden);
  cleanup();
  expect(render(ResultsOnlyNotice, { exercises: [{ name: 'Welle' }], shared: true }).container.textContent?.trim()).toBe('');
});
