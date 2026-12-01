import { redirect } from "@sveltejs/kit";

/** Old links (bookmarks, history) to the MC check; they open Digital grading now (MC tab while MC items are open) (issues #368, #236). */
export function load({ params, url }) {
  redirect(308, `/exam/${encodeURIComponent(params.id)}/grade${url.search}`);
}
