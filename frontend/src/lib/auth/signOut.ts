/** Ending the server session, and remembering across the load of /unlock when that did not reach the server. */
import { writable } from 'svelte/store';
import { api } from '#lib/api/client';
import { safeSessionStorage } from '#lib/utils/storage';

const FAILED_KEY = 'bg_sign_out_failed';

/** True while the last sign-out of this tab did not reach the server; /unlock says so. */
export const signOutFailed = writable(safeSessionStorage.getItem(FAILED_KEY) !== null);

export function noteSignOut(reachedServer: boolean): void {
  if (reachedServer) safeSessionStorage.removeItem(FAILED_KEY);
  else safeSessionStorage.setItem(FAILED_KEY, '1');
  signOutFailed.set(!reachedServer);
}

/** Never throws: locking the tab must not depend on the server. */
export async function endServerSession(): Promise<void> {
  await api.post('/auth/logout', undefined, { silentError: true }).then(
    () => noteSignOut(true),
    () => noteSignOut(false),
  );
}
