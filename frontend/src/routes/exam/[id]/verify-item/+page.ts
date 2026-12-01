import { redirect } from "@sveltejs/kit";

/** Old links (bookmarks, history) to the former item route; the MC item view now lives in the MC tab of "Check automatic results" (issue #368). */
export function load({ params, url }) {
  redirect(308, `/exam/${encodeURIComponent(params.id)}/check/mc${url.search}`);
}
