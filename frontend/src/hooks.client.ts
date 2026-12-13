import type { HandleClientError } from '@sveltejs/kit/hooks';
import { errorRef, reportStudentPageError, studentPageOf } from '#lib/sharing/studentPage';

/** Gives an unexpected client error (a failed chunk load on a phone, an old in-app browser) a shareable `ref` for the error page; on a student page it is also reported anonymously. 404s and app errors keep SvelteKit's defaults. */
export const handleError: HandleClientError = ({ kind, error }) => {
  if (kind !== 'unknown') return;
  // A custom hook replaces SvelteKit's own logging: without this a page crash leaves no trace in the console.
  console.error(error);
  const studentPage = studentPageOf(window.location.pathname);
  if (studentPage) reportStudentPageError(studentPage, 'boot', error);
  return { ref: errorRef(error) };
};
