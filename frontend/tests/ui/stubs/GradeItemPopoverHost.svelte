<script lang="ts">
  // Test host for GradeItemPopover: owns `info` as state and clears it on close, as the gradebook table and cards do.
  import GradeItemPopover from '../../../src/lib/components/gradebook/GradeItemPopover.svelte';
  import type { GradeItemRecord, GradingScheme } from '../../../src/lib/db/schema';

  let { item, scheme, onEditItem }: { item: GradeItemRecord; scheme: GradingScheme; onEditItem: (item: GradeItemRecord) => void } = $props();
  // svelte-ignore state_referenced_locally
  let info = $state.raw<{ item: GradeItemRecord; at: { x: number; y: number } } | null>({ item, at: { x: 10, y: 10 } });
</script>

<GradeItemPopover {info} {scheme} courseId="c1" readonly={false} {onEditItem} onClose={() => (info = null)} />
