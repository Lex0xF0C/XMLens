/**
 * Document size tiers (`ADR-0017`). Pure and DOM-free so the same policy can drive the app, workers,
 * and a future CLI.
 *
 * - `normal`: `< 5 MiB` and at most `150,000` elements — full live features.
 * - `large`: `5-20 MiB`, or more than `150,000` elements — same features, longer debounce/timeouts,
 *   larger Format output allowance.
 * - `huge`: `> 20 MiB` up to the `50 MiB` hard cap — read-only, statistics only (streamed).
 * - `refused`: above the hard cap.
 */
export type DocumentTier = 'normal' | 'large' | 'huge' | 'refused';

const MIB = 1024 * 1024;

export const NORMAL_TIER_MAX_BYTES = 5 * MIB;
export const NORMAL_TIER_MAX_ELEMENTS = 150_000;
/** Largest document that is loaded into the editor; anything above is `huge` (read-only). */
export const LARGE_TIER_MAX_BYTES = 20 * MIB;
/** Hard cap: files above this size are refused outright. */
export const HUGE_TIER_MAX_BYTES = 50 * MIB;

export interface DocumentTierInput {
  /** UTF-8 byte length (or raw file size when the text is not decoded). */
  readonly bytes: number;
  /** Exact or estimated element count, when known. */
  readonly elementCount?: number;
}

/**
 * Classifies a document by byte size and, when known, element count (`ADR-0017` decision 1).
 * Element count can only promote `normal` to `large`; it never changes `huge`/`refused`.
 */
export function classifyDocumentTier(input: DocumentTierInput): DocumentTier {
  if (input.bytes > HUGE_TIER_MAX_BYTES) {
    return 'refused';
  }
  if (input.bytes > LARGE_TIER_MAX_BYTES) {
    return 'huge';
  }
  if (
    input.bytes >= NORMAL_TIER_MAX_BYTES ||
    (input.elementCount !== undefined && input.elementCount > NORMAL_TIER_MAX_ELEMENTS)
  ) {
    return 'large';
  }
  return 'normal';
}

/**
 * UTF-8 byte length of a JavaScript string without allocating an encoded copy. Lone surrogates
 * count as 3 bytes (U+FFFD), matching `TextEncoder`.
 */
export function utf8ByteLengthOfString(text: string): number {
  let bytes = 0;
  const length = text.length;
  for (let i = 0; i < length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Cheap upper-bound-ish estimate of the element count: counts `<` followed by a name-start
 * character. Comments/CDATA containing markup-like text can over-count slightly; that only ever
 * promotes a document to the `large` tier. Stops early once `stopAfter` is exceeded.
 */
export function estimateElementCount(
  text: string,
  stopAfter: number = Number.POSITIVE_INFINITY,
): number {
  let count = 0;
  let from = text.indexOf('<');
  while (from !== -1 && from + 1 < text.length) {
    const code = text.charCodeAt(from + 1);
    // `/` `!` `?` start end tags, comments/CDATA/DOCTYPE, and PIs.
    if (code !== 0x2f && code !== 0x21 && code !== 0x3f) {
      count += 1;
      if (count > stopAfter) {
        return count;
      }
    }
    from = text.indexOf('<', from + 1);
  }
  return count;
}

/**
 * Classifies decoded text. The element estimate is only computed when it could change the answer.
 */
export function classifyDocumentText(text: string): DocumentTier {
  const bytes = utf8ByteLengthOfString(text);
  // 150,000 elements need at least 4 bytes each (`<a/>`), so smaller texts cannot exceed the cap.
  if (bytes < NORMAL_TIER_MAX_ELEMENTS * 4) {
    return classifyDocumentTier({ bytes });
  }
  return classifyDocumentTier({
    bytes,
    elementCount: estimateElementCount(text, NORMAL_TIER_MAX_ELEMENTS),
  });
}
