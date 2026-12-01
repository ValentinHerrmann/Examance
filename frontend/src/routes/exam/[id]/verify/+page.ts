import { redirect } from "@sveltejs/kit";

/** Old links (bookmarks, history) to the former verify page; it is the MC tab of "Check automatic results" now (issue #368). */
export function load({ params, url }) {
  redirect(308, `/exam/${encodeURIComponent(params.id)}/check/mc${url.search}`);
}
