/**
 * Literal text search and replace over decoded Project files. Pure and DOM-free.
 *
 * Deliberately literal (optional case folding and whole-word matching, no regular expressions):
 * the search runs on the main thread against user-supplied content, and an untrusted pattern
 * must not be able to stall the page.
 */

export interface TextSearchOptions {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
}

export interface TextMatch {
  /** UTF-16 offset of the match start in the searched text. */
  readonly offset: number;
  readonly length: number;
  /** 1-based line and column (UTF-16 units) of the match start; lines split on LF, CRLF, or CR. */
  readonly line: number;
  readonly column: number;
  /** The full line containing the match start, truncated to `LINE_PREVIEW_MAX` units. */
  readonly lineText: string;
}

export const LINE_PREVIEW_MAX = 200;

function isWordUnit(ch: string | undefined): boolean {
  return ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);
}

function foldCase(text: string): string {
  // Fold with toLowerCase only when it preserves length, so offsets stay valid.
  const folded = text.toLowerCase();
  return folded.length === text.length ? folded : text;
}

/** Returns the start offsets of every non-overlapping match, in order, up to `limit`. */
export function findOffsets(
  text: string,
  query: string,
  options: TextSearchOptions,
  limit = Number.POSITIVE_INFINITY,
): number[] {
  if (query === '') {
    return [];
  }
  const haystack = options.caseSensitive ? text : foldCase(text);
  const needle = options.caseSensitive ? query : foldCase(query);
  const result: number[] = [];
  let from = 0;
  while (result.length < limit) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) {
      break;
    }
    from = at + needle.length;
    if (options.wholeWord) {
      const wordy = isWordUnit(text[at - 1]) || isWordUnit(text[at + needle.length]);
      if (wordy) {
        from = at + 1;
        continue;
      }
    }
    result.push(at);
  }
  return result;
}

/** Finds matches with line/column and a line preview for each. */
export function searchText(
  text: string,
  query: string,
  options: TextSearchOptions,
  limit = Number.POSITIVE_INFINITY,
): TextMatch[] {
  const offsets = findOffsets(text, query, options, limit);
  if (offsets.length === 0) {
    return [];
  }
  const matches: TextMatch[] = [];
  let line = 1;
  let lineStart = 0;
  let cursor = 0;
  for (const offset of offsets) {
    while (cursor < offset) {
      const ch = text.charCodeAt(cursor);
      if (ch === 10 || (ch === 13 && text.charCodeAt(cursor + 1) !== 10)) {
        line += 1;
        lineStart = cursor + 1;
      }
      cursor += 1;
    }
    let lineEnd = lineStart;
    while (
      lineEnd < text.length &&
      text.charCodeAt(lineEnd) !== 10 &&
      text.charCodeAt(lineEnd) !== 13
    ) {
      lineEnd += 1;
    }
    matches.push({
      offset,
      length: query.length,
      line,
      column: offset - lineStart + 1,
      lineText: text.slice(lineStart, Math.min(lineEnd, lineStart + LINE_PREVIEW_MAX)),
    });
  }
  return matches;
}

/** Replaces every non-overlapping match; the replacement is inserted literally. */
export function replaceText(
  text: string,
  query: string,
  replacement: string,
  options: TextSearchOptions,
): { readonly text: string; readonly count: number } {
  const offsets = findOffsets(text, query, options);
  if (offsets.length === 0) {
    return { text, count: 0 };
  }
  const parts: string[] = [];
  let last = 0;
  for (const at of offsets) {
    parts.push(text.slice(last, at), replacement);
    last = at + query.length;
  }
  parts.push(text.slice(last));
  return { text: parts.join(''), count: offsets.length };
}
