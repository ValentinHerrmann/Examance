import { redirect } from "@sveltejs/kit";

/** Old links to the AI suggestions tab (issue #368): suggestions are reviewed in the exercise passes of Digital grading now (issue #236); an item link opens its pass. */
export function load({ params, url }) {
  const base = `/exam/${encodeURIComponent(params.id)}/grade`;
  const sub = url.searchParams.get("submissionId");
  const ex = url.searchParams.get("exerciseId");
  redirect(308, sub && ex ? `${base}?${new URLSearchParams({ exercise: ex, start: sub }).toString()}` : `${base}/exercises`);
}
