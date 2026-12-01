<script lang="ts">
  import { page } from "$app/state";
  import GradingSession from "#lib/components/grading/GradingSession.svelte";
</script>

<GradingSession examId={page.params.id || ""} />
