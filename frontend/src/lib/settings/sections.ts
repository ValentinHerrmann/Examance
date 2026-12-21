/** Ids of the Settings sections in the "Account" group, in page order. Admins hold no student data (issue #58), so they get no GDPR or hygiene section; the account-data export (GDPR Art. 15/20) and the deletion are there for every account. */
export type AccountSectionId = 'security' | 'agents' | 'gdpr' | 'hygiene' | 'account-data' | 'delete-account';

export function accountSections(isAdmin: boolean): AccountSectionId[] {
  return [
    'security',
    // Agent tokens act for a teaching account (issue #361); admins hold no teaching data.
    ...(isAdmin ? [] : (['agents', 'gdpr', 'hygiene'] as const)),
    'account-data',
    'delete-account',
  ];
}
