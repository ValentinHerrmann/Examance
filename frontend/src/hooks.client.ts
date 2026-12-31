import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { errorRef, reportStudentPageError, studentPageOf } from '#lib/sharing/studentPage';

/** The demo build has no backend: its in-memory one and its invented session must be there before the first request (issue #608). */
export const init: ClientInit = async () => {
  if (__IS_DEMO__) await (await import('#lib/demo/boot')).bootDemo();
};

/** Gives an unexpected client error (a failed chunk load on a phone, an old in-app browser) a shareable `ref` for the error page; on a student page it is also reported anonymously. 404s and app errors keep SvelteKit's defaults. */
export const handleError: HandleClientError = ({ kind, error }) => {
  if (kind !== 'unknown') return;
  // A custom hook replaces SvelteKit's own logging: without this a page crash leaves no trace in the console.
  console.error(error);
  const studentPage = studentPageOf(window.location.pathname);
  if (studentPage) reportStudentPageError(studentPage, 'boot', error);
  return { ref: errorRef(error) };
};
