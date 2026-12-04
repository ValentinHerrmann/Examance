<script lang="ts">
  // The "Whole exams" tab of Digital grading: how many students are fully graded and the full review's start buttons; keyed so another exam loads its own data.
  import { page } from "$app/state";
  import GradingStart from "#lib/components/grading/GradingStart.svelte";

  let examId = $derived(page.params.id || "");
</script>

{#key examId}<GradingStart {examId} whole />{/key}
