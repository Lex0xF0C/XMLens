import type { XmlStatsData } from '@xmlens/core';
import type { WorkerStatsCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';

export type StatsStatusKind =
  'empty' | 'not-well-formed' | 'ok' | 'truncated' | 'too-large' | 'timeout' | 'error';

export type TabStatsState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'not-well-formed' }
  | {
      readonly kind: 'ok';
      readonly data: XmlStatsData;
      readonly truncated: false;
    }
  | {
      readonly kind: 'truncated';
      readonly data: XmlStatsData;
      readonly truncated: true;
    }
  | { readonly kind: 'too-large'; readonly limitMb: number }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'error'; readonly detail?: string };

export interface TabStatsEntry {
  readonly statsState: TabStatsState;
  readonly statsEpoch: number;
  readonly isLoading: boolean;
}

export interface AsyncStatsGuardInput {
  readonly requestEpoch: number;
  readonly currentEpoch: number;
  readonly sentText: string;
  readonly currentText: string;
  readonly isComposing: boolean;
}

export interface SlicedStatsRows<T> {
  readonly visibleRows: readonly T[];
  readonly totalCount: number;
  readonly isLimited: boolean;
  readonly canToggle: boolean;
}

export const STATS_DEBOUNCE_MS = 100;
export const STATS_TABLE_DEFAULT_LIMIT = 20;

export function createInitialTabStatsEntry(): TabStatsEntry {
  return {
    statsState: { kind: 'empty' },
    statsEpoch: 0,
    isLoading: false,
  };
}

export function getStatsData(state: TabStatsState): XmlStatsData | null {
  if (state.kind === 'ok' || state.kind === 'truncated') {
    return state.data;
  }
  return null;
}

/**
 * Discards stale or composition-interrupted statistics worker results.
 */
export function shouldDiscardAsyncStatsResult(input: AsyncStatsGuardInput): boolean {
  if (input.isComposing) {
    return true;
  }
  if (input.requestEpoch !== input.currentEpoch) {
    return true;
  }
  return input.sentText !== input.currentText;
}

/**
 * Maps a `WorkerStatsCallResult` to a `TabStatsState`, returning `null` if cancelled.
 */
export function statsStateFromWorkerOutcome(outcome: WorkerStatsCallResult): TabStatsState | null {
  switch (outcome.status) {
    case 'cancelled':
      return null;
    case 'timeout':
      return { kind: 'timeout' };
    case 'error':
      return outcome.message ? { kind: 'error', detail: outcome.message } : { kind: 'error' };
    case 'ok': {
      const { result } = outcome;
      if (result.status === 'empty') {
        return { kind: 'empty' };
      }
      if (result.status === 'not-well-formed') {
        return { kind: 'not-well-formed' };
      }
      if (result.truncated) {
        return {
          kind: 'truncated',
          data: result,
          truncated: true,
        };
      }
      return {
        kind: 'ok',
        data: result,
        truncated: false,
      };
    }
  }
}

/**
 * Maps non-well-formed `ValidationStatus` values directly into `TabStatsState`.
 * Returns `null` when the document is well-formed and can be populated by `computeXmlStats`.
 */
export function statsStateFromValidationStatus(status: ValidationStatus): TabStatsState | null {
  switch (status.kind) {
    case 'empty':
      return { kind: 'empty' };
    case 'too-large':
      return { kind: 'too-large', limitMb: status.limitMb };
    case 'huge':
      // Statistics are the one analysis available for Huge documents; they are streamed later.
      return null;
    case 'worker-timeout':
      return { kind: 'timeout' };
    case 'worker-error':
    case 'read-error':
      return status.detail ? { kind: 'error', detail: status.detail } : { kind: 'error' };
    case 'decode-error':
      return { kind: 'error' };
    case 'format-failed':
      return status.reason === 'output-too-large'
        ? { kind: 'too-large', limitMb: status.limitMb ?? 1 }
        : status.detail
          ? { kind: 'error', detail: status.detail }
          : { kind: 'error' };
    case 'checked':
      if (!status.result.wellFormed) {
        return { kind: 'not-well-formed' };
      }
      return null;
  }
}

export function applyStatsResultToEntry(
  entry: TabStatsEntry,
  nextState: TabStatsState,
): TabStatsEntry {
  return {
    ...entry,
    statsState: nextState,
    isLoading: false,
  };
}

/**
 * Caps long statistics tables to `limit` rows unless `showAll` is toggled on.
 */
export function sliceStatsRows<T>(
  rows: readonly T[],
  showAll: boolean,
  limit: number = STATS_TABLE_DEFAULT_LIMIT,
): SlicedStatsRows<T> {
  const safeLimit = Math.max(1, Math.floor(limit));
  const canToggle = rows.length > safeLimit;
  const isLimited = canToggle && !showAll;
  return {
    visibleRows: isLimited ? rows.slice(0, safeLimit) : rows,
    totalCount: rows.length,
    isLimited,
    canToggle,
  };
}
