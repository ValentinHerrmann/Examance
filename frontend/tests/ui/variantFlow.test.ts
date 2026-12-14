// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { ExerciseRecord } from '../../src/lib/db/schema';

const post = vi.fn();
vi.mock('../../src/lib/api/client', () => ({ api: { post: (url: string, body: unknown) => post(url, body) } }));
vi.mock('../../src/lib/components/LatexEditor.svelte', async () => import('./stubs/PropsProbe.svelte'));

const { default: VariantFlow } = await import('../../src/lib/components/exercise-library/VariantFlow.svelte');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

describe('VariantFlow (issue #469)', () => {
  it('creates one variant when Save is clicked twice', async () => {
    let release!: (v: unknown) => void;
    post.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const onSaved = vi.fn();
    const { component } = render(VariantFlow, { onSaved });
    (component as unknown as { open: (ex: ExerciseRecord) => void }).open({ id: 'ex1', name: 'Bruch', latexBody: 'x' } as ExerciseRecord);
    await settle();
    await fireEvent.input(document.getElementById('variantKey') as HTMLInputElement, { target: { value: 'B' } });
    const save = screen.getByRole('button', { name: translate('exercises.variantModal.saveButton') });
    await fireEvent.click(save);
    await fireEvent.click(save);
    release({});
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});
