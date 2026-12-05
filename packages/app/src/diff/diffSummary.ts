/** DOM-free helpers for the XML comparison dialog. */
import type { XmlDifference } from '@xmlens/core';
import type { DiffCallResult } from '@xmlens/workers';
import type { XmlDiffResult } from '@xmlens/core';

/** Longest value excerpt shown in the list (longer values are cut with an ellipsis). */
export const DIFF_VALUE_EXCERPT = 60;

export function excerpt(value: string, max: number = DIFF_VALUE_EXCERPT): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  const chars = [...flat];
  return chars.length <= max ? flat : `${chars.slice(0, max).join('')}…`;
}

/** Text of the value change shown under an item, or `null` when there is no value to show. */
export function valueChangeParts(
  d: XmlDifference,
): { readonly left: string | null; readonly right: string | null } | null {
  if (d.leftValue === undefined && d.rightValue === undefined) {
    return null;
  }
  return {
    left: d.leftValue === undefined ? null : excerpt(d.leftValue),
    right: d.rightValue === undefined ? null : excerpt(d.rightValue),
  };
}

/** Range to select in the active (left) document when an item is activated. */
export function jumpRange(d: XmlDifference): { readonly from: number; readonly to: number } {
  if (d.left !== undefined) {
    return { from: d.left.offset, to: d.left.endOffset };
  }
  return { from: d.anchorOffset, to: d.anchorOffset };
}

export type DiffUiResult =
  | { readonly status: 'diff'; readonly result: Extract<XmlDiffResult, { ok: true }> }
  | { readonly status: 'not-well-formed'; readonly side: 'left' | 'right' }
  | { readonly status: 'too-large'; readonly side: 'left' | 'right' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

/** Maps a worker call into a UI result (`null` when cancelled). */
export function mapDiffCallResult(call: DiffCallResult): DiffUiResult | null {
  switch (call.status) {
    case 'cancelled':
      return null;
    case 'timeout':
      return { status: 'timeout' };
    case 'error':
      return { status: 'error', message: call.message };
    case 'ok':
      return call.result.ok
        ? { status: 'diff', result: call.result }
        : { status: call.result.reason, side: call.result.side };
  }
}

export interface LineViewRow {
  readonly number: number;
  readonly text: string;
  /** `null` for unchanged lines. */
  readonly mark: 'removed' | 'added' | 'changed' | null;
}

export interface LineView {
  readonly rows: readonly LineViewRow[];
  /** `true` when the document has more lines than `maxLines`. */
  readonly truncated: boolean;
}

/**
 * Builds the rows of one side-by-side column: every source line, marked when a difference span
 * touches it. `side` picks the left spans (removed/changed) or the right ones (added/changed).
 */
export function buildLineView(
  text: string,
  differences: readonly XmlDifference[],
  side: 'left' | 'right',
  maxLines = 2000,
): LineView {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 0x0a || (c === 0x0d && text.charCodeAt(i + 1) !== 0x0a)) {
      starts.push(i + 1);
    }
  }
  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  };
  const marks = new Map<number, 'removed' | 'added' | 'changed'>();
  for (const d of differences) {
    const span = side === 'left' ? d.left : d.right;
    if (span === undefined) {
      continue;
    }
    const from = lineOf(span.offset);
    const to = lineOf(Math.max(span.offset, span.endOffset - 1));
    for (let line = from; line <= to; line += 1) {
      const previous = marks.get(line);
      marks.set(line, previous !== undefined && previous !== d.kind ? 'changed' : d.kind);
    }
  }
  const total = starts.length;
  const rows: LineViewRow[] = [];
  for (let line = 0; line < Math.min(total, maxLines); line += 1) {
    const start = starts[line] as number;
    const end = line + 1 < total ? (starts[line + 1] as number) : text.length;
    rows.push({
      number: line + 1,
      text: text.slice(start, end).replace(/[\r\n]+$/, ''),
      mark: marks.get(line) ?? null,
    });
  }
  return { rows, truncated: total > maxLines };
}
