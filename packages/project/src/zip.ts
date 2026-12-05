/**
 * Hardened ZIP reader/writer for Project import and export (`ADR-0022`).
 *
 * `fflate` only inflates; every safety property below is enforced here because the archive is
 * untrusted (`AGENTS.md` §4.2.11): entry-count cap, declared and actual size caps, a ratio check
 * against zip bombs, rejection of Zip64/encrypted/unsupported entries, and a CRC-32 check that
 * `fflate` does not perform. Path safety (zip-slip, NFC, case collisions) is applied afterwards by
 * the import planner using `normalizeProjectPath`.
 */
import { unzipSync, zipSync } from 'fflate';

export interface ZipLimits {
  /** Maximum number of central-directory entries (files and directories). */
  readonly maxEntries: number;
  readonly maxBytesPerFile: number;
  readonly maxTotalBytes: number;
  /** Entries larger than 1 MiB whose declared/compressed ratio exceeds this are rejected. */
  readonly maxRatio: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = Object.freeze({
  maxEntries: 10_000,
  maxBytesPerFile: 16 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
  maxRatio: 200,
});

export type ZipErrorCode =
  | 'not-a-zip'
  | 'zip64-unsupported'
  | 'too-many-entries'
  | 'file-too-large'
  | 'total-too-large'
  | 'ratio-exceeded'
  | 'unsupported-entry'
  | 'size-mismatch'
  | 'crc-mismatch'
  | 'corrupt';

export interface ZipEntry {
  /** Name exactly as stored in the archive (not yet path-normalized). */
  readonly name: string;
  readonly bytes: Uint8Array;
}

export type ReadZipResult =
  | { readonly ok: true; readonly entries: readonly ZipEntry[]; readonly directories: number }
  | { readonly ok: false; readonly code: ZipErrorCode; readonly detail?: string };

let crcTable: Uint32Array | null = null;

/** CRC-32 (IEEE 802.3), as used by ZIP. */
export function crc32(bytes: Uint8Array): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  const table = crcTable;
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (table[(crc ^ (bytes[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Minimal lenient UTF-8 decoder (this package is DOM-free, so no `TextDecoder`). */
function decodeUtf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i] as number;
    let cp = 0xfffd;
    let len = 1;
    if (b < 0x80) {
      cp = b;
    } else if (b >= 0xc2 && b < 0xe0 && i + 1 < bytes.length) {
      cp = ((b & 0x1f) << 6) | ((bytes[i + 1] as number) & 0x3f);
      len = 2;
    } else if (b >= 0xe0 && b < 0xf0 && i + 2 < bytes.length) {
      cp =
        ((b & 0x0f) << 12) |
        (((bytes[i + 1] as number) & 0x3f) << 6) |
        ((bytes[i + 2] as number) & 0x3f);
      len = 3;
    } else if (b >= 0xf0 && b < 0xf5 && i + 3 < bytes.length) {
      cp =
        ((b & 0x07) << 18) |
        (((bytes[i + 1] as number) & 0x3f) << 12) |
        (((bytes[i + 2] as number) & 0x3f) << 6) |
        ((bytes[i + 3] as number) & 0x3f);
      len = 4;
    }
    out += cp > 0x10ffff || (cp >= 0xd800 && cp < 0xe000) ? '\ufffd' : String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const MIB = 1024 * 1024;

interface CentralEntry {
  readonly name: string;
  readonly flags: number;
  readonly method: number;
  readonly crc: number;
  readonly compressedSize: number;
  readonly size: number;
}

type CentralScan =
  | { readonly ok: true; readonly entries: readonly CentralEntry[] }
  | { readonly ok: false; readonly code: ZipErrorCode; readonly detail?: string };

/** Reads the central directory ourselves so limits are checked before anything is inflated. */
function scanCentralDirectory(bytes: Uint8Array, limits: ZipLimits): CentralScan {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lowest = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= lowest; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    return { ok: false, code: 'not-a-zip' };
  }
  const total = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    return { ok: false, code: 'zip64-unsupported' };
  }
  if (total > limits.maxEntries) {
    return { ok: false, code: 'too-many-entries', detail: String(total) };
  }
  if (cdOffset + cdSize > eocd) {
    return { ok: false, code: 'corrupt', detail: 'central directory out of range' };
  }
  const entries: CentralEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < total; i += 1) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== CD_SIGNATURE) {
      return { ok: false, code: 'corrupt', detail: 'bad central directory entry' };
    }
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compressedSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    if (p + 46 + nameLen > bytes.length) {
      return { ok: false, code: 'corrupt', detail: 'name out of range' };
    }
    if (compressedSize === 0xffffffff || size === 0xffffffff) {
      return { ok: false, code: 'zip64-unsupported' };
    }
    // Legacy archives without the UTF-8 flag use CP437; decoding as UTF-8 is lossy but safe,
    // and the path is normalized/validated afterwards.
    const name = decodeUtf8(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, flags, method, crc, compressedSize, size });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { ok: true, entries };
}

/**
 * Extracts a ZIP archive with the safety limits applied. Memory use is bounded by the declared
 * (checked) total size; a forged header cannot make the output larger than what was approved.
 */
export function readZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ReadZipResult {
  const scan = scanCentralDirectory(bytes, limits);
  if (!scan.ok) {
    return scan;
  }
  const declared = new Map<string, CentralEntry>();
  let totalBytes = 0;
  let directories = 0;
  for (const entry of scan.entries) {
    if (entry.name.endsWith('/')) {
      directories += 1;
      continue;
    }
    if (declared.has(entry.name)) {
      return { ok: false, code: 'unsupported-entry', detail: entry.name };
    }
    if ((entry.flags & 1) !== 0 || (entry.method !== 0 && entry.method !== 8)) {
      return { ok: false, code: 'unsupported-entry', detail: entry.name };
    }
    if (entry.size > limits.maxBytesPerFile) {
      return { ok: false, code: 'file-too-large', detail: entry.name };
    }
    if (entry.size > MIB && entry.size / Math.max(1, entry.compressedSize) > limits.maxRatio) {
      return { ok: false, code: 'ratio-exceeded', detail: entry.name };
    }
    totalBytes += entry.size;
    if (totalBytes > limits.maxTotalBytes) {
      return { ok: false, code: 'total-too-large' };
    }
    declared.set(entry.name, entry);
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (info) => !info.name.endsWith('/') && declared.has(info.name),
    });
  } catch (error) {
    return { ok: false, code: 'corrupt', detail: error instanceof Error ? error.message : '' };
  }

  const entries: ZipEntry[] = [];
  for (const [name, data] of Object.entries(files)) {
    const expected = declared.get(name);
    if (!expected) {
      continue;
    }
    if (data.length !== expected.size) {
      return { ok: false, code: 'size-mismatch', detail: name };
    }
    if (crc32(data) !== expected.crc) {
      return { ok: false, code: 'crc-mismatch', detail: name };
    }
    entries.push({ name, bytes: data });
  }
  if (entries.length !== declared.size) {
    return { ok: false, code: 'corrupt', detail: 'entries differ from central directory' };
  }
  return { ok: true, entries, directories };
}

export interface ZipInputFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/**
 * Builds a deterministic ZIP (fixed timestamp, input order, UTF-8 names) so exporting the same
 * Project twice yields identical bytes.
 */
export function writeZip(files: readonly ZipInputFile[]): Uint8Array {
  const mtime = Date.UTC(1980, 0, 1);
  const input: Record<string, [Uint8Array, { level: 6; mtime: number }]> = {};
  for (const file of files) {
    input[file.path] = [file.bytes, { level: 6, mtime }];
  }
  return zipSync(input);
}
