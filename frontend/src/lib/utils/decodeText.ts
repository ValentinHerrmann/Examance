/** Decodes an uploaded text file: UTF-8, or Windows-1252 when the bytes are no valid UTF-8 (Excel/Mebis CSVs), so umlauts survive. */
export function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
