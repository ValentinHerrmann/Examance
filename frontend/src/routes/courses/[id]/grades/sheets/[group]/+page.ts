import { redirect } from '@sveltejs/kit';
import { sheetUseHref } from '#lib/utils/links';

/** Sheet uses moved out of the gradebook (issue #219): old links land on their new page. */
export function load({ params, url }) {
  redirect(308, `${sheetUseHref(params.id, params.group)}${url.search}`);
}
