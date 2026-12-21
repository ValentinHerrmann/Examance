// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';

const askConfirm = vi.fn(async () => false);
vi.mock('../../src/lib/stores/appDialogs', async (orig) => ({ ...(await orig<object>()), askConfirm: (...args: unknown[]) => askConfirm(...(args as [])) }));

const { default: InviteForm } = await import('../../src/lib/components/admin/InviteForm.svelte');

async function fillAndSend(role: 'teacher' | 'admin') {
  const onInvite = vi.fn(async () => true);
  render(InviteForm, { busy: false, onInvite });
  await fireEvent.input(screen.getByLabelText(translate('admin.users.emailLabel'), { exact: false }), { target: { value: 'new@example.com' } });
  await fireEvent.change(screen.getByLabelText(translate('admin.users.roleLabel'), { exact: false }), { target: { value: role } });
  await fireEvent.submit(document.querySelector('form')!);
  return onInvite;
}

beforeEach(() => askConfirm.mockClear());
afterEach(cleanup);

describe('InviteForm (#472)', () => {
  it('asks before inviting an admin and sends nothing when declined', async () => {
    askConfirm.mockResolvedValueOnce(false);
    const onInvite = await fillAndSend('admin');
    await vi.waitFor(() => expect(askConfirm).toHaveBeenCalledTimes(1));
    expect(askConfirm).toHaveBeenCalledWith(translate('admin.invite.adminMessage', { email: 'new@example.com' }), expect.objectContaining({ severity: 'danger' }));
    expect(onInvite).not.toHaveBeenCalled();
  });

  it('invites the admin once confirmed', async () => {
    askConfirm.mockResolvedValueOnce(true);
    const onInvite = await fillAndSend('admin');
    await vi.waitFor(() => expect(onInvite).toHaveBeenCalledWith('new@example.com', 'admin', expect.anything()));
  });

  it('invites a teacher without asking', async () => {
    const onInvite = await fillAndSend('teacher');
    await vi.waitFor(() => expect(onInvite).toHaveBeenCalledTimes(1));
    expect(askConfirm).not.toHaveBeenCalled();
  });
});
