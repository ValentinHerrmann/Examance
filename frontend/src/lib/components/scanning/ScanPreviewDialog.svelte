<script lang="ts">
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import ScanPreviewModal from "#lib/components/scanning/ScanPreviewModal.svelte";
  import { sessionStore } from "#lib/stores/session";
  import { openScan } from "#lib/db/dbEncryption";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import type { ExamFileFields } from "#lib/export/fileName";
  import { translate } from "#lib/i18n";

  interface PreviewItem {
    id: string;
    pseudonymHmac: string;
    fallbackCode: string;
    studentName?: string;
    studentNumber?: string;
    createdAt: string;
    scanCt?: Uint8Array;
    scanIv?: Uint8Array;
    totalScore?: number;
    annotationCt?: Uint8Array;
    annotationIv?: Uint8Array;
  }

  interface Props {
    examId: string;
    /** The exam's fields for the download name (issue #337). */
    exam?: ExamFileFields;
  }

  let { examId, exam = {} }: Props = $props();

  let modalOpen = $state(false);
  // Raw: the record came from a repository.
  let item: PreviewItem | null = $state.raw(null);
  let objectUrl: string | null = $state(null);
  let isPdf = $state(false);
  let loading = $state(false);
  let error = $state("");
  /** Bumped on every open/close: a slower earlier decrypt must not show (or leak) its scan. */
  let seq = 0;

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

  onMount(() => () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });

  /** The sealed scan bytes of `target`, read from the repository when the list row has none; null when superseded or failed. */
  async function sealedScanOf(target: PreviewItem, key: CryptoKey | null, mySeq: number) {
    if (target.scanCt && target.scanIv) return { scanCt: target.scanCt, scanIv: target.scanIv };
    try {
      const fullSub = await submissionRepository.getById(examId, target.id, key);
      return mySeq === seq ? { scanCt: fullSub?.scanCt, scanIv: fullSub?.scanIv } : null;
    } catch (err) {
      if (mySeq !== seq) return null;
      loading = false;
      error = translate("scanning.errorLoadScan", { message: errorText(err) });
      return null;
    }
  }

  /** Decrypts the scan of `target` and shows it. */
  export async function open(target: PreviewItem) {
    close();
    const mySeq = seq;
    item = target;
    modalOpen = true;
    loading = true;
    error = "";

    const session = get(sessionStore);
    const key = session.sessionKey;
    const fallbackKey = session.fallbackSessionKey;
    const sealed = await sealedScanOf(target, key || fallbackKey, mySeq);
    if (sealed === null) return;
    const { scanCt, scanIv } = sealed;

    // Two different faults: the server returned no scan bytes, or this tab holds no key to open them.
    if (!scanCt || !scanIv || (!key && !fallbackKey)) {
      loading = false;
      error = translate(!scanCt || !scanIv ? "scanning.errorPreviewNoScan" : "scanning.errorNoSessionKey");
      return;
    }

    try {
      const decryptedBytes = await openScan(target.id, scanCt, scanIv, (key || fallbackKey)!, fallbackKey);
      if (mySeq !== seq) return;
      const pdf =
        decryptedBytes.length > 4 &&
        decryptedBytes[0] === 0x25 && // %
        decryptedBytes[1] === 0x50 && // P
        decryptedBytes[2] === 0x44 && // D
        decryptedBytes[3] === 0x46; // F

      isPdf = pdf;
      const blob = new Blob([decryptedBytes as BlobPart], { type: pdf ? "application/pdf" : "image/png" });
      objectUrl = URL.createObjectURL(blob);
    } catch (err) {
      if (mySeq !== seq) return;
      console.error("Preview decryption failed:", err);
      error = translate("scanning.errorPreviewDecrypt");
    } finally {
      if (mySeq === seq) loading = false;
    }
  }

  function close() {
    seq++;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    modalOpen = false;
    item = null;
    isPdf = false;
    error = "";
  }
</script>

<ScanPreviewModal open={modalOpen} {item} {exam} {objectUrl} {isPdf} {loading} {error} onClose={close} />
