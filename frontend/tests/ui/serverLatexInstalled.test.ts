// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { DEFAULT_FEATURES } from '../../src/lib/api/admin';
import { translate } from '../../src/lib/i18n';
import { capabilitiesStore } from '../../src/lib/stores/capabilities';

const { default: SettingsForm } = await import('../../src/lib/components/settings/SettingsForm.svelte');
const { default: FeatureSwitches } = await import('../../src/lib/components/admin/FeatureSwitches.svelte');

function server(installed: boolean) {
  capabilitiesStore.set({ accountId: null, storageMode: null, allowedStorageModes: [], features: { server_latex: false, server_latex_installed: installed } });
}

afterEach(() => {
  cleanup();
  capabilitiesStore.set(null);
});

describe('server LaTeX on a server without the LaTeX service', () => {
  it.each([[true, 'storagePolicy.notEnabled'], [false, 'settings.latex.notInstalled']] as const)('tells the teacher the reason (installed: %s)', (installed, key) => {
    server(installed);
    const view = render(SettingsForm, { part: 'latex', storageMode: null, allowedModes: [], serverLatexEnabled: false });
    expect(view.getByText(translate(key))).toBeTruthy();
  });

  it.each([[true, 'admin.features.server_latex'], [false, 'admin.features.serverLatexMissing']] as const)('marks the admin switch that does nothing (installed: %s)', (installed, key) => {
    server(installed);
    const view = render(FeatureSwitches, { features: DEFAULT_FEATURES, onChange: () => {} });
    expect((view.getByRole('switch', { name: translate(key) }) as HTMLButtonElement).disabled).toBe(!installed);
  });
});
