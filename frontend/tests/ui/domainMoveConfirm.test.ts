// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { ApiError } from '../../src/lib/api/client';
import type { FactorConfirmation } from '../../src/lib/api/mfa';
import { translate } from '../../src/lib/i18n';
import type { ConfirmFactor } from '../../src/lib/services/keyEnvelopeService';

const proof = { factor: 'passkey', handle: 'h', challenge_b64: 'c', credential_json: '{}' } as FactorConfirmation;
const vars = { from: 'old.example', host: 'new.example' };

vi.mock('../../src/lib/domainMove', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  domainMove: { from: 'old.example', to: 'new.example' },
  newHost: () => 'new.example',
  onNewAddress: () => true,
  onOldAddress: () => false,
  signedInWithOldPasskey: () => true,
}));
vi.mock('../../src/lib/stores/session', async (importOriginal) => {
  const { readable } = await import('svelte/store');
  return { ...(await importOriginal<object>()), isUnlocked: readable(true), sessionStore: { ...readable({ teacherId: 't' }) } };
});
vi.mock('../../src/lib/stores/workspaceState', async (importOriginal) => {
  const { readable } = await import('svelte/store');
  return { ...(await importOriginal<object>()), workspaceStatusStore: readable('ready') };
});
vi.mock('../../src/lib/api/webauthn', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPasskeys: async () => [{ id: '1', legacy: true }],
}));
vi.mock('../../src/lib/api/mfa', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMfaStatus: async () => ({ enrolled: ['passkey'] }),
}));
vi.mock('../../src/lib/services/secondFactor', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  passkeyConfirmation: async () => proof,
}));
const registered = vi.fn();
vi.mock('../../src/lib/services/passkeyRegistration', () => ({
  addPasskey: (_id: string, _name: null, confirm: ConfirmFactor) =>
    confirm(async (confirmation) => {
      if (!confirmation) throw new ApiError(403, 'ERR_CONFIRMATION_REQUIRED', 'confirm');
      registered(confirmation);
    }),
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('https://new.example/'), route: { id: '/' } } }));

const { default: DomainMoveNotice } = await import('../../src/lib/components/layout/DomainMoveNotice.svelte');

afterEach(cleanup);

it('asks for the factor above the required new passkey, and cancelling leaves that dialog usable', async () => {
  const view = render(DomainMoveNotice);
  const create = await view.findByText(translate('domainMove.createPasskey', vars));
  await fireEvent.click(create);
  await view.findByText(translate('security.confirm.why'));
  // Equal z-index, so the later one in the page is the upper one.
  expect(view.getAllByRole('dialog').at(-1)!.textContent).toContain(translate('security.confirm.why'));

  await fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(view.queryByText(translate('security.confirm.why'))).toBeNull());
  expect(view.queryByRole('alert')).toBeNull();
  expect(registered).not.toHaveBeenCalled();

  await fireEvent.click(view.getByText(translate('domainMove.createPasskey', vars)));
  await fireEvent.click(await view.findByText('Passkey'));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(registered).toHaveBeenCalledWith(proof);
});
