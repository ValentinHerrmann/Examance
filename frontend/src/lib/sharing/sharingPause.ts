/** The account-wide sharing pause (exercises and exams together), used by the library's and the exams' Sharing menu and banner. */

import { get } from 'svelte/store';
import { apiErrorMessage } from '#lib/api/client';
import { setSharingPaused } from '#lib/api/exerciseSharing';
import { translate } from '#lib/i18n';
import { capabilitiesStore, markSharingPaused } from '#lib/stores/capabilities';

/** Pauses or resumes sharing; returns the error text, or "" when it worked. */
export async function toggleSharingPause(): Promise<string> {
  const paused = get(capabilitiesStore)?.sharingPaused === true;
  try {
    await setSharingPaused(!paused);
    markSharingPaused(!paused);
    return '';
  } catch (err) {
    return apiErrorMessage(err, translate('forks.pause.failed'));
  }
}
