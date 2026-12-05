import { decodeDocumentBytes } from './xmlBytes';

/**
 * Test-only helpers. `TextEncoder` is unavailable under this package's `lib: ["ES2022"]`,
 * so UTF-8 encoding is done by hand. Not exported from the package barrel.
 */
export function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else if (cp <= 0x7ff) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

export function utf8Decode(bytes: Uint8Array | undefined): string {
  if (bytes === undefined) {
    return '';
  }
  const r = decodeDocumentBytes(bytes);
  return r.ok ? r.text : '';
}

/** `structuredClone` exists in Node and browsers but not in the ES2022 lib typings. */
export const structuredCloneForTest = (
  globalThis as unknown as { structuredClone: <T>(value: T) => T }
).structuredClone;
