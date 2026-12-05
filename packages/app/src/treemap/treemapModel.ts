import { findOutlineNodeAtOffset, type OutlineNode } from '@xmlens/core';
import {
  buildTreemapLayout,
  type TreemapLayoutResult,
  type TreemapOptions,
  type TreemapRect,
} from '@xmlens/viz';
import type { WorkerOutlineCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';

export type TreemapStatusKind =
  'empty' | 'not-well-formed' | 'ok' | 'too-large' | 'timeout' | 'error';

export type TabTreemapState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'not-well-formed' }
  | {
      readonly kind: 'ok';
      readonly layout: TreemapLayoutResult;
      readonly outlineNodes: readonly OutlineNode[];
      readonly truncatedByOutline: boolean;
    }
  | { readonly kind: 'too-large'; readonly limitMb: number }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'error'; readonly detail?: string };

export interface ActivatedTreemapJumpTarget {
  readonly nodeId: number;
  readonly offset: number;
}

export interface TabTreemapEntry {
  readonly treemapState: TabTreemapState;
  readonly focusedNodeId: number | null;
  readonly selectedNodeId: number | null;
  readonly lastActivatedJump: ActivatedTreemapJumpTarget | null;
  readonly treemapEpoch: number;
  readonly isLoading: boolean;
}

export interface AsyncTreemapGuardInput {
  readonly requestEpoch: number;
  readonly currentEpoch: number;
  readonly sentText: string;
  readonly currentText: string;
  readonly isComposing: boolean;
}

export interface TreemapKeyDownOutcome {
  readonly nextEntry: TabTreemapEntry;
  readonly activateNodeOffset: number | null;
  readonly handled: boolean;
}

export const TREEMAP_DEBOUNCE_MS = 100;

export function createInitialTabTreemapEntry(): TabTreemapEntry {
  return {
    treemapState: { kind: 'empty' },
    focusedNodeId: null,
    selectedNodeId: null,
    lastActivatedJump: null,
    treemapEpoch: 0,
    isLoading: false,
  };
}

export function getTreemapLayout(state: TabTreemapState): TreemapLayoutResult | null {
  return state.kind === 'ok' ? state.layout : null;
}

/**
 * Discards stale or composition-interrupted treemap worker results.
 */
export function shouldDiscardAsyncTreemapResult(input: AsyncTreemapGuardInput): boolean {
  if (input.isComposing) {
    return true;
  }
  if (input.requestEpoch !== input.currentEpoch) {
    return true;
  }
  return input.sentText !== input.currentText;
}

/**
 * Maps a `WorkerOutlineCallResult` to `TabTreemapState`, building the squarified layout via `@xmlens/viz`.
 */
export function treemapStateFromWorkerOutcome(
  outcome: WorkerOutlineCallResult,
  layoutOptions?: TreemapOptions,
): TabTreemapState | null {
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
      const layout = buildTreemapLayout(result.nodes, layoutOptions);
      if (layout.status === 'empty') {
        return { kind: 'empty' };
      }
      return {
        kind: 'ok',
        layout,
        outlineNodes: result.nodes,
        truncatedByOutline: result.truncated,
      };
    }
  }
}

/**
 * Maps non-well-formed `ValidationStatus` values directly into `TabTreemapState`.
 * Returns `null` when the document is well-formed and should be built from worker outline nodes.
 */
export function treemapStateFromValidationStatus(status: ValidationStatus): TabTreemapState | null {
  switch (status.kind) {
    case 'empty':
      return { kind: 'empty' };
    case 'too-large':
    case 'huge':
      return { kind: 'too-large', limitMb: status.limitMb };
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

function buildRectLookup(rects: readonly TreemapRect[]): ReadonlyMap<number, TreemapRect> {
  const map = new Map<number, TreemapRect>();
  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i];
    if (rect) {
      map.set(rect.nodeId, rect);
    }
  }
  return map;
}

/**
 * Applies a resolved `TabTreemapState` onto a tab entry while keeping valid focus/selection targets.
 */
export function applyTreemapResultToEntry(
  entry: TabTreemapEntry,
  nextState: TabTreemapState,
): TabTreemapEntry {
  if (nextState.kind !== 'ok') {
    return {
      ...entry,
      treemapState: nextState,
      focusedNodeId: null,
      selectedNodeId: null,
      lastActivatedJump: null,
      isLoading: false,
    };
  }

  const { layout } = nextState;
  const rectByNodeId = buildRectLookup(layout.rects);
  const firstTerminalId = layout.terminalRects[0]?.nodeId ?? null;

  const nextSelected =
    entry.selectedNodeId !== null && rectByNodeId.has(entry.selectedNodeId)
      ? entry.selectedNodeId
      : null;

  const focusedRect =
    entry.focusedNodeId !== null ? rectByNodeId.get(entry.focusedNodeId) : undefined;
  const nextFocused = focusedRect && focusedRect.isTerminal ? focusedRect.nodeId : firstTerminalId;

  const nextJump =
    entry.lastActivatedJump !== null && rectByNodeId.has(entry.lastActivatedJump.nodeId)
      ? entry.lastActivatedJump
      : null;

  return {
    ...entry,
    treemapState: nextState,
    focusedNodeId: nextFocused,
    selectedNodeId: nextSelected,
    lastActivatedJump: nextJump,
    isLoading: false,
  };
}

/**
 * Synchronizes treemap highlight with editor caret offset, mapping pruned deep/tiny elements
 * up to their nearest rendered treemap ancestor. No-ops while `treemapHasFocus` is true.
 */
export function syncTreemapSelectionFromOffset(
  entry: TabTreemapEntry,
  offset: number,
  options: { readonly treemapHasFocus: boolean },
): TabTreemapEntry {
  if (options.treemapHasFocus) {
    return entry;
  }
  if (entry.treemapState.kind !== 'ok') {
    return entry;
  }

  const { layout, outlineNodes } = entry.treemapState;
  if (layout.rects.length === 0 || outlineNodes.length === 0) {
    return entry;
  }

  const rectByNodeId = buildRectLookup(layout.rects);
  const firstTerminalId = layout.terminalRects[0]?.nodeId ?? null;

  if (
    entry.lastActivatedJump !== null &&
    entry.lastActivatedJump.offset === offset &&
    rectByNodeId.has(entry.lastActivatedJump.nodeId)
  ) {
    const jumpId = entry.lastActivatedJump.nodeId;
    const jumpRect = rectByNodeId.get(jumpId);
    const nextFocused = jumpRect && jumpRect.isTerminal ? jumpId : entry.focusedNodeId;
    if (entry.selectedNodeId === jumpId && entry.focusedNodeId === nextFocused) {
      return entry;
    }
    return {
      ...entry,
      selectedNodeId: jumpId,
      focusedNodeId: nextFocused ?? firstTerminalId,
    };
  }

  const matched = findOutlineNodeAtOffset(outlineNodes, offset);
  if (!matched) {
    const fallbackFocus = entry.focusedNodeId ?? firstTerminalId;
    if (
      entry.selectedNodeId === null &&
      entry.focusedNodeId === fallbackFocus &&
      entry.lastActivatedJump === null
    ) {
      return entry;
    }
    return {
      ...entry,
      selectedNodeId: null,
      focusedNodeId: fallbackFocus,
      lastActivatedJump: null,
    };
  }

  // Walk up parent pointers iteratively in case `matched` was pruned by depth/minArea/maxTiles.
  let targetId: number | null = matched.id;
  const visited = new Set<number>();
  while (targetId !== null && !rectByNodeId.has(targetId) && !visited.has(targetId)) {
    visited.add(targetId);
    const outlineNode: OutlineNode | undefined = outlineNodes[targetId];
    targetId = outlineNode ? outlineNode.parentId : null;
  }

  if (targetId === null || !rectByNodeId.has(targetId)) {
    targetId = firstTerminalId;
  }

  const targetRect = targetId !== null ? rectByNodeId.get(targetId) : undefined;
  const nextFocused =
    targetRect && targetRect.isTerminal
      ? targetRect.nodeId
      : (entry.focusedNodeId ?? firstTerminalId);

  if (
    entry.selectedNodeId === targetId &&
    entry.focusedNodeId === nextFocused &&
    entry.lastActivatedJump === null
  ) {
    return entry;
  }

  return {
    ...entry,
    selectedNodeId: targetId,
    focusedNodeId: nextFocused,
    lastActivatedJump: null,
  };
}

/**
 * Keyboard handler across visible terminal treemap tiles (`ArrowRight`, `ArrowDown`,
 * `ArrowLeft`, `ArrowUp`, `Home`, `End`, `Enter`, `' '`).
 */
export function handleTreemapKeyDown(entry: TabTreemapEntry, key: string): TreemapKeyDownOutcome {
  if (entry.treemapState.kind !== 'ok') {
    return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }
  const tiles = entry.treemapState.layout.terminalRects;
  if (tiles.length === 0) {
    return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }

  const currentId = entry.focusedNodeId ?? entry.selectedNodeId ?? tiles[0]?.nodeId ?? null;
  let currentIdx = tiles.findIndex((tile) => tile.nodeId === currentId);
  if (currentIdx < 0) {
    currentIdx = 0;
  }
  const currentTile = tiles[currentIdx];
  if (!currentTile) {
    return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }

  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown': {
      const nextTile = tiles[Math.min(tiles.length - 1, currentIdx + 1)] ?? currentTile;
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: nextTile.nodeId,
          selectedNodeId: nextTile.nodeId,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'ArrowLeft':
    case 'ArrowUp': {
      const prevTile = tiles[Math.max(0, currentIdx - 1)] ?? currentTile;
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: prevTile.nodeId,
          selectedNodeId: prevTile.nodeId,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'Home': {
      const firstTile = tiles[0] ?? currentTile;
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: firstTile.nodeId,
          selectedNodeId: firstTile.nodeId,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'End': {
      const lastTile = tiles[tiles.length - 1] ?? currentTile;
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: lastTile.nodeId,
          selectedNodeId: lastTile.nodeId,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'Enter':
    case ' ': {
      const offset = currentTile.startOffset;
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: currentTile.nodeId,
          selectedNodeId: currentTile.nodeId,
          lastActivatedJump: { nodeId: currentTile.nodeId, offset },
        },
        activateNodeOffset: offset,
        handled: true,
      };
    }

    default:
      return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }
}

export function activateTreemapNode(
  entry: TabTreemapEntry,
  nodeId: number,
): { readonly nextEntry: TabTreemapEntry; readonly offset: number | null } {
  if (entry.treemapState.kind !== 'ok') {
    return { nextEntry: entry, offset: null };
  }
  const rect = entry.treemapState.layout.rects.find((item) => item.nodeId === nodeId);
  if (!rect) {
    return { nextEntry: entry, offset: null };
  }
  const nextFocused = rect.isTerminal ? rect.nodeId : entry.focusedNodeId;
  return {
    nextEntry: {
      ...entry,
      focusedNodeId: nextFocused,
      selectedNodeId: rect.nodeId,
      lastActivatedJump: { nodeId: rect.nodeId, offset: rect.startOffset },
    },
    offset: rect.startOffset,
  };
}
