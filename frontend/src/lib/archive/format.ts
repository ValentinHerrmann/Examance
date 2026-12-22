/** .bgproj archive format. Header: 6 bytes magic "BGPROJ", 1 version byte (byte 6), 16 Argon2id salt, 12 AES-GCM nonce, 4 ciphertext length (uint32 BE), 2 reserved; then the AES-GCM ciphertext of the inner bundle. */
/** Magic plus version byte: the first 7 header bytes. */
export const BGPROJ_MAGIC = new Uint8Array([0x42, 0x47, 0x50, 0x52, 0x4f, 0x4a, 0x01]);
export const BGPROJ_VERSION = 0x01;

/** File names (issue #145): the whole workspace and a single exam differ only in scope, not in format. */
export const WORKSPACE_ARCHIVE_EXT = '.examance';
export const EXAM_ARCHIVE_EXT = '.examance-exam';
/** What the import picker accepts: both archive kinds, old `.bgproj` backups and re-importable ZIP exports. */
export const IMPORT_ACCEPT = '.examance,.examance-exam,.bgproj,.zip';

export const HEADER_SIZE = 41;
export const SALT_OFFSET = 7;
export const NONCE_OFFSET = 23;
export const PAYLOAD_OFFSET = 41;

export interface ProgressEvent {
  stage: string;
  current: number;
  total: number;
}

export type ProgressCallback = (event: {
  phase: string;
  current: number;
  total: number;
  message?: string;
}) => void;

/** A decrypted archive or ZIP payload: tables by name, each read through `asList`. */
export type ArchivePayload = Record<string, unknown>;
/** A payload row read field by field (conflict scan, title inference). */
export type ArchiveRow = Record<string, unknown>;

/** A payload table as rows of *T*; anything but an array reads as empty. */
export const asList = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
