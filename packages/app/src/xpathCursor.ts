import { getXPathFromOutline, type XPathFromOutlineResult } from '@xmlens/core';
import type { WorkerXPathCallResult } from '@xmlens/workers';
import {
  computeOutlineSourceSignature,
  outlineSourceSignaturesMatch,
  type OutlineSourceSignature,
  type TabOutlineState,
} from './outline/outlineTreeModel';

export const XPATH_DEBOUNCE_MS = 150;

export type XPathStatusState =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'path';
      readonly breadcrumb: string;
      readonly xpath: string;
    };

export interface AsyncXPathDiscardCheck {
  readonly requestEpoch: number;
  readonly currentEpoch: number;
  readonly sentText: string;
  readonly sentOffset: number;
  readonly currentText: string;
  readonly currentOffset: number;
  readonly isComposing: boolean;
}

export type OutlineXPathFallbackReason = 'composing' | 'truncated' | 'not-ready' | 'text-mismatch';

export interface CursorXPathOutlineInput {
  readonly outlineState: TabOutlineState;
  readonly outlineSourceSignature: OutlineSourceSignature | null;
  readonly currentText: string;
  readonly currentOffset: number;
  readonly isComposing: boolean;
}

export type CursorXPathOutlineResolution =
  | {
      readonly usedOutline: true;
      readonly status: XPathStatusState;
    }
  | {
      readonly usedOutline: false;
      readonly fallbackReason: OutlineXPathFallbackReason;
    };

/**
 * Returns true when an async cursor XPath response is stale (IME composition active, request
 * epoch superseded, editor text changed, or caret moved while the worker call was in flight) and
 * must be discarded.
 */
export function shouldDiscardAsyncXPathResult(state: AsyncXPathDiscardCheck): boolean {
  return (
    state.isComposing ||
    state.requestEpoch !== state.currentEpoch ||
    state.sentText !== state.currentText ||
    state.sentOffset !== state.currentOffset
  );
}

/**
 * Converts a worker XPath lookup outcome into the status bar display state (`'path'` or `'none'`).
 */
export function xpathStatusFromWorkerOutcome(outcome: WorkerXPathCallResult): XPathStatusState {
  if (outcome.status !== 'ok' || !outcome.result.ok || outcome.result.segments.length === 0) {
    return { kind: 'none' };
  }
  return {
    kind: 'path',
    breadcrumb: outcome.result.breadcrumb,
    xpath: outcome.result.xpath,
  };
}

/**
 * Converts a `getXPathFromOutline` result into the status bar display state (`'path'` or `'none'`).
 */
export function xpathStatusFromOutlineResult(result: XPathFromOutlineResult): XPathStatusState {
  if (!result.ok || result.segments.length === 0) {
    return { kind: 'none' };
  }
  return {
    kind: 'path',
    breadcrumb: result.breadcrumb,
    xpath: result.xpath,
  };
}

/**
 * Resolves cursor XPath synchronously from the active tab's `OutlineNode[]` when all eligibility
 * preconditions hold:
 * 1. Not currently inside an IME composition (`!input.isComposing`),
 * 2. `input.outlineState.kind === 'ok'` (`'truncated'` MUST fall back to full parsing in
 *    `xpathWorkerClient.getXPathAtOffset`, because `maxNodes` truncation drops trailing elements
 *    and can alter sibling counts or ancestor paths relative to full-document XPath),
 * 3. `input.outlineSourceSignature` matches `computeOutlineSourceSignature(input.currentText)`.
 *
 * Returns `{ usedOutline: false, fallbackReason }` otherwise so callers use the async worker path.
 */
export function resolveCursorXPathFromOutline(
  input: CursorXPathOutlineInput,
): CursorXPathOutlineResolution {
  if (input.isComposing) {
    return { usedOutline: false, fallbackReason: 'composing' };
  }
  if (input.outlineState.kind === 'truncated') {
    return { usedOutline: false, fallbackReason: 'truncated' };
  }
  if (input.outlineState.kind !== 'ok') {
    return { usedOutline: false, fallbackReason: 'not-ready' };
  }
  if (
    !outlineSourceSignaturesMatch(
      input.outlineSourceSignature,
      computeOutlineSourceSignature(input.currentText),
    )
  ) {
    return { usedOutline: false, fallbackReason: 'text-mismatch' };
  }
  const result = getXPathFromOutline(input.outlineState.nodes, input.currentOffset);
  return {
    usedOutline: true,
    status: xpathStatusFromOutlineResult(result),
  };
}
