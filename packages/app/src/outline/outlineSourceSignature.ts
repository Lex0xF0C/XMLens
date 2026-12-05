/**
 * Lightweight content identity signature for the XML string used to build a tab's outline.
 * Using UTF-16 length plus two independent 32-bit hashes avoids retaining duplicate multi-MiB
 * source string copies per tab outside CodeMirror's document buffer, at the theoretical trade-off
 * of negligible hash collision risk for identical-length strings.
 */
export interface OutlineSourceSignature {
  readonly length: number;
  readonly hashA: number;
  readonly hashB: number;
}

/**
 * Computes a lightweight, DOM-free `(length, hashA, hashB)` fingerprint over UTF-16 code units
 * so callers can verify outline freshness against current editor text without duplicating `xmlText`.
 */
export function computeOutlineSourceSignature(text: string): OutlineSourceSignature {
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    hashA = Math.imul(hashA ^ code, 0x01000193) >>> 0;
    hashB = Math.imul(hashB ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return {
    length: text.length,
    hashA,
    hashB,
  };
}

export function outlineSourceSignaturesMatch(
  a: OutlineSourceSignature | null,
  b: OutlineSourceSignature | null,
): boolean {
  return (
    a !== null && b !== null && a.length === b.length && a.hashA === b.hashA && a.hashB === b.hashB
  );
}
