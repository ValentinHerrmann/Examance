import { redirect } from "@sveltejs/kit";

/** Old links (bookmarks, history) to the check step; they open Digital grading (MC tab while MC items are open), an item link its MC item (issues #368, #236). */
export function load({ params, url }) {
  const base = `/exam/${encodeURIComponent(params.id)}/grade`;
  redirect(308, url.searchParams.has("submissionId") ? `${base}/mc${url.search}` : `${base}${url.search}`);
}
