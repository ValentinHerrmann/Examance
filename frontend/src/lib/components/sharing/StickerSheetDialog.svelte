<script lang="ts">
  /** The sticker form as a dialog: key slips from the Share page (issue #212), and from the Print step stickers or copies for chosen students, e.g. a sticker for extra paper. It downloads itself, so the Print step's full-set files and ticks stay as they are. */
  import type { ComponentProps } from "svelte";
  import { t } from "#lib/i18n";
  import { Modal } from "#lib/components/ui";
  import StickerSheetForm from "./StickerSheetForm.svelte";

  type FormProps = ComponentProps<typeof StickerSheetForm>;

  interface Props extends Pick<FormProps, "examId" | "keysOnly" | "pick" | "stickersOnly" | "output" | "exam" | "entries" | "loadExamPdf" | "versionPlan" | "copiesUnavailable" | "largePrint" | "booklet" | "bookletOffsetMm" | "stickersPerStudent"> {
    /** The dialog title (default: print QR codes). */
    title?: string;
    onClose: () => void;
  }

  let { title, onClose, ...form }: Props = $props();
  let busy = $state(false);
</script>

<Modal open={true} size="medium" title={title ?? $t("sharing.stickers.title")} onClose={busy ? undefined : onClose} closeOnEscape={!busy}>
  <StickerSheetForm {...form} bind:busy onDone={onClose} />
</Modal>
