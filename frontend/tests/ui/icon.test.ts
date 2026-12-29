// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { faPen } from '@fortawesome/free-solid-svg-icons';
import Icon from '../../src/lib/components/ui/Icon.svelte';

afterEach(cleanup);

const classes = (className?: string) => [...render(Icon, { icon: faPen, class: className }).container.querySelector('svg')!.classList];

describe('Icon width', () => {
  it('lets a width from the caller win over the automatic one', () => {
    expect(classes('w-5 text-muted')).toContain('w-5');
    cleanup();
    expect(classes('w-5 text-muted')).not.toContain('w-auto');
  });

  it('keeps the automatic width otherwise', () => {
    expect(classes()).toContain('w-auto');
    cleanup();
    expect(classes('max-w-5')).toContain('w-auto');
  });
});
