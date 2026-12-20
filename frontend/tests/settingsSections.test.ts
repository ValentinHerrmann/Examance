import { describe, expect, it } from 'vitest';
import { accountSections } from '../src/lib/settings/sections';

describe('Settings account sections', () => {
  it('offers the account-data export and deletion to teachers and admins', () => {
    expect(accountSections(false)).toEqual(['security', 'agents', 'gdpr', 'hygiene', 'account-data', 'delete-account']);
    expect(accountSections(true)).toEqual(['security', 'account-data', 'delete-account']);
  });
});
