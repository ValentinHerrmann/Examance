<script lang="ts">
  /** One scanned page as a tappable thumbnail in `RearrangePagesDialog` (issue #381). */
  interface Props {
    url: string;
    label: string;
    picked: boolean;
    disabled: boolean;
    onPick: () => void;
  }

  let { url, label, picked, disabled, onPick }: Props = $props();
</script>

<button
  type="button"
  class="flex w-full flex-col items-center gap-1 rounded-md border-2 p-1 text-xs {picked ? 'border-primary bg-surface-sunken' : 'border-transparent hover:border-line'}"
  aria-pressed={picked}
  {disabled}
  onclick={onPick}
>
  <img src={url} alt="" class="w-full rounded-sm border border-line bg-white" />
  <span class="text-muted">{label}</span>
</button>
