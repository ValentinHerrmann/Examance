<script lang="ts">
  // Stands in for GradingWorkspace: no canvas, merged marks go straight to the store.
  import { gradingStore, type VectorStroke } from '../../../src/lib/grading/gradingStore';

  export const replaceStrokes = (strokes: VectorStroke[]) => gradingStore.setCurrentStrokes(strokes);
</script>
