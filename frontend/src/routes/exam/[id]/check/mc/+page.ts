import { redirect } from "@sveltejs/kit";

/** Old links (bookmarks, history) to the MC check; it is the MC tab of Digital grading now (issues #368, #236). */
export function load({ params, url }) {
  redirect(308, `/exam/${encodeURIComponent(params.id)}/grade/mc${url.search}`);
}
