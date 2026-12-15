import { getLatestForSlot, type CompileKind } from "#lib/latex/compileCache";

/** The view itself goes into the Blob, never its `buffer`: a subarray would bring the whole buffer along. */
export function pdfBytesToUrl(bytes: Uint8Array): string {
  return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
}

/** Object URLs for the last compile of this exam/exercise in the memory cache (`hasCompiledSlot` loads one kept from before a reload). */
export function getCachedPreview(
  kind: Extract<CompileKind, "exam" | "exercise">,
  id: string
): { angabe: string | null; loesung: string | null } {
  const a = getLatestForSlot({ kind, id, variant: "angabe" });
  const l = getLatestForSlot({ kind, id, variant: "loesung" });
  return {
    angabe: a ? pdfBytesToUrl(a.pdfBytes) : null,
    loesung: l ? pdfBytesToUrl(l.pdfBytes) : null,
  };
}
