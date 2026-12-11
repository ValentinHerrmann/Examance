import { redirect } from '@sveltejs/kit';
import { courseSheetsHref } from '#lib/utils/links';

/** Bounce forwards in mails sent before issue #219 name a sheet use here; it now lives in the Criterion sheets tab. */
export function load({ params, url }) {
  const scope = url.searchParams.get('sheet');
  if (scope) redirect(308, `${courseSheetsHref(params.id)}?sheet=${encodeURIComponent(scope)}`);
}
