<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  // The Review step (issue #276): Send to students and Objections as route tabs.
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import { faCommentDots } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Tabs, actionIcons } from "#lib/components/ui";
  import { reviewsHref, shareHref } from "#lib/utils/links";
  import { examNavContext } from "#lib/stores/shell";

  let { children }: { children?: Snippet } = $props();

  let examId = $derived(page.params.id || "");
  let active = $derived(page.url.pathname.startsWith(reviewsHref(examId)) ? "objections" : "share");
  // Open objections, counted by the exam layout from the share list (no extra request).
  let objections = $derived($examNavContext?.examId === examId ? $examNavContext.progress.review?.objections : undefined);
  // Objections students may still send stay reachable after the module was switched off.
  let showObjections = $derived($moduleOn("objections") || active === "objections" || !!objections);
  let showShare = $derived(active === "share" || ($moduleOn("scans") && $moduleOn("result_sharing")));
</script>

<div class="px-3 pt-2 xl:px-6 xl:pt-3">
  <Tabs
    compact
    label={$t("exam.sidebar.review")}
    value={active}
    items={[
      ...(showShare ? [{ id: "share", label: $t("exam.review.tabShare"), href: shareHref(examId), icon: actionIcons.share }] : []),
      ...(showObjections ? [{ id: "objections", label: $t("exam.review.tabObjections"), href: reviewsHref(examId), icon: faCommentDots, ...(objections ? { count: objections } : {}) }] : []),
    ]}
  />
</div>
{@render children?.()}
