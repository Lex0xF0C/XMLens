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
