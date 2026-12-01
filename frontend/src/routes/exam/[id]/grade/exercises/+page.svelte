<script lang="ts">
  // The "By exercise" tab of Digital grading (issue #236): the grading start page; keyed so another exam loads its own data.
  import { page } from "$app/state";
  import GradingStart from "#lib/components/grading/GradingStart.svelte";

  let examId = $derived(page.params.id || "");
</script>

{#key examId}<GradingStart {examId} />{/key}
