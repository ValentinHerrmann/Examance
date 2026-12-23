// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { DEFAULT_FEATURES, type AdminUser } from '../../src/lib/api/admin';
import AccountList from '../../src/lib/components/admin/AccountList.svelte';
import ResetFactorsDialog from '../../src/lib/components/admin/ResetFactorsDialog.svelte';
import { translate } from '../../src/lib/i18n';

const account = (over: Partial<AdminUser>): AdminUser => ({
  id: 'u1',
  email: 't@example.org',
  role: 'teacher',
  created_at: '2026-12-01T10:00:00Z',
  approved_at: '2026-12-01T10:00:00Z',
  registration_note: null,
  features: { ...DEFAULT_FEATURES },
  password_set: true,
  password_blocked: false,
  ...over,
});

afterEach(cleanup);

describe('ResetFactorsDialog', () => {
  const texts = { confirm: translate('admin.resetFactors.confirm'), misuse: translate('admin.resetFactors.suspected_misuse.title') };

  it('asks for the reason before it lets the admin continue', async () => {
    const onConfirm = vi.fn();
    const user = account({});
    const view = render(ResetFactorsDialog, { user, busy: false, onConfirm, onCancel: vi.fn() });
    const confirm = view.getByText(texts.confirm).closest('button')!;
    expect(confirm.disabled).toBe(true);
    await fireEvent.click(view.getByText(texts.misuse));
    expect(view.getByText(translate('admin.resetFactors.mailboxFirst'))).toBeTruthy();
    expect(confirm.disabled).toBe(false);
    await fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith(user, 'suspected_misuse');
  });

  it('starts without a choice for the next account', async () => {
    const props = { busy: false, onConfirm: vi.fn(), onCancel: vi.fn() };
    const view = render(ResetFactorsDialog, { ...props, user: account({}) });
    await fireEvent.click(view.getByText(texts.misuse));
    await view.rerender({ ...props, user: account({ id: 'u2' }) });
    expect(view.getByText(texts.confirm).closest('button')!.disabled).toBe(true);
  });
});

it('says that a blocked password stays blocked', () => {
  const user = account({ password_set: false, password_blocked: true });
  const view = render(ResetFactorsDialog, { user, busy: false, onConfirm: vi.fn(), onCancel: vi.fn() });
  expect(view.getByText(translate('admin.resetFactors.device_lost.textBlocked'))).toBeTruthy();
});

describe('AccountList factor reset', () => {
  const props = { busy: new Set<string>(), onToggleFeature: vi.fn(), onResendInvite: vi.fn(), onResetFactors: vi.fn(), ownId: null, onDelete: vi.fn() };
  const offered = (user: AdminUser) => {
    const view = render(AccountList, { ...props, users: [user] });
    return view.queryAllByText(translate('admin.accounts.resetFactors')).length > 0;
  };

  it.each([
    ['an active teacher', account({}), true],
    ['a teacher with a blocked password', account({ password_set: false, password_blocked: true }), true],
    ['an open invitation', account({ password_set: false }), false],
    ['an admin', account({ role: 'admin' }), false],
  ])('for %s', (_name, user, expected) => {
    expect(offered(user)).toBe(expected);
  });

  it('marks a blocked password and offers the link again', () => {
    const view = render(AccountList, { ...props, users: [account({ password_set: false, password_blocked: true })] });
    expect(view.getAllByText(translate('admin.accounts.statusBlocked')).length).toBeGreaterThan(0);
    expect(view.getAllByText(translate('admin.accounts.resendLink')).length).toBeGreaterThan(0);
  });
});
