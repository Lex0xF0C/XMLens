import { findOutlineNodeAtOffset, type OutlineNode } from '@xmlens/core';
import type { WorkerOutlineCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';
import {
  computeOutlineSourceSignature,
  outlineSourceSignaturesMatch,
  type OutlineSourceSignature,
} from './outlineSourceSignature';

export { computeOutlineSourceSignature, outlineSourceSignaturesMatch, type OutlineSourceSignature };

export type OutlineStatusKind =
  'empty' | 'not-well-formed' | 'ok' | 'truncated' | 'too-large' | 'timeout' | 'error';

export type TabOutlineState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'not-well-formed' }
  | {
      readonly kind: 'ok';
      readonly nodes: readonly OutlineNode[];
      readonly maxDepth: number;
      readonly truncated: false;
    }
  | {
      readonly kind: 'truncated';
      readonly nodes: readonly OutlineNode[];
      readonly maxDepth: number;
      readonly truncated: true;
    }
  | { readonly kind: 'too-large'; readonly limitMb: number }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'error'; readonly detail?: string };

export interface ActivatedJumpTarget {
  readonly nodeId: number;
  readonly offset: number;
}

export interface TabOutlineEntry {
  readonly outlineState: TabOutlineState;
  readonly sourceSignature: OutlineSourceSignature | null;
  readonly expandedIds: ReadonlySet<number>;
  readonly selectedNodeId: number | null;
  readonly focusedNodeId: number | null;
  readonly lastActivatedJump: ActivatedJumpTarget | null;
  readonly outlineEpoch: number;
  readonly isLoading: boolean;
}

export interface OutlineTreeNodeMeta {
  readonly childIds: readonly number[];
  readonly setSize: number;
  readonly posInSet: number;
}

export interface VisibleOutlineRow {
  readonly node: OutlineNode;
  readonly level: number;
  readonly setSize: number;
  readonly posInSet: number;
  readonly hasChildren: boolean;
  readonly isExpanded: boolean;
}

export interface AsyncOutlineGuardInput {
  readonly requestEpoch: number;
  readonly currentEpoch: number;
  readonly sentText: string;
  readonly currentText: string;
  readonly isComposing: boolean;
}

export interface OutlineKeyDownOutcome {
  readonly nextEntry: TabOutlineEntry;
  readonly activateNodeOffset: number | null;
  readonly handled: boolean;
}

export interface OutlineVirtualRangeInput {
  readonly totalCount: number;
  readonly scrollTop: number;
  readonly viewportHeight: number;
  readonly rowHeight: number;
  readonly overscan: number;
  readonly pinnedIndex: number | null;
  readonly threshold?: number;
}

export interface OutlineVirtualWindow {
  readonly isVirtualized: boolean;
  readonly totalCount: number;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly pinnedBeforeIndex: number | null;
  readonly pinnedAfterIndex: number | null;
  readonly topSpacerHeightPx: number;
  readonly bottomSpacerHeightPx: number;
  readonly totalHeightPx: number;
}

export interface ScrollToRowInput {
  readonly rowIndex: number;
  readonly totalCount: number;
  readonly currentScrollTop: number;
  readonly viewportHeight: number;
  readonly rowHeight: number;
  readonly stageOffsetTop: number;
}

export const OUTLINE_DEBOUNCE_MS = 100;
export const OUTLINE_VIRTUALIZATION_THRESHOLD = 500;
/**
 * Fixed CSS row height (`28px` = `24px` toggle icon + `2px` vertical padding + `2px` border)
 * used in virtualized outline mode so window bounds and scroll offsets remain deterministic on
 * first render without post-layout DOM measurement jitter across Light/Dark/High-Contrast themes.
 */
export const OUTLINE_ROW_HEIGHT_PX = 28;
export const OUTLINE_VIRTUAL_OVERSCAN = 8;

export function createInitialTabOutlineEntry(): TabOutlineEntry {
  return {
    outlineState: { kind: 'empty' },
    sourceSignature: null,
    expandedIds: new Set<number>(),
    selectedNodeId: null,
    focusedNodeId: null,
    lastActivatedJump: null,
    outlineEpoch: 0,
    isLoading: false,
  };
}

export function getOutlineNodesList(state: TabOutlineState): readonly OutlineNode[] {
  if (state.kind === 'ok' || state.kind === 'truncated') {
    return state.nodes;
  }
  return [];
}

/**
 * Discards stale or composition-interrupted outline worker results.
 */
export function shouldDiscardAsyncOutlineResult(input: AsyncOutlineGuardInput): boolean {
  if (input.isComposing) {
    return true;
  }
  if (input.requestEpoch !== input.currentEpoch) {
    return true;
  }
  return input.sentText !== input.currentText;
}

/**
 * Maps a `WorkerOutlineCallResult` to a `TabOutlineState`, returning `null` if cancelled.
 */
export function outlineStateFromWorkerOutcome(
  outcome: WorkerOutlineCallResult,
): TabOutlineState | null {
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
          nodes: result.nodes,
          maxDepth: result.maxDepth,
          truncated: true,
        };
      }
      return {
        kind: 'ok',
        nodes: result.nodes,
        maxDepth: result.maxDepth,
        truncated: false,
      };
    }
  }
}

/**
 * Maps non-well-formed `ValidationStatus` values directly into `TabOutlineState`.
 * Returns `null` when the document is well-formed and should be populated by `buildOutline`.
 */
export function outlineStateFromValidationStatus(status: ValidationStatus): TabOutlineState | null {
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

/**
 * Applies a resolved `TabOutlineState` onto a tab's outline entry while preserving valid
 * expanded/focused nodes across incremental edits or resetting cleanly when empty/invalid.
 */
export function applyOutlineResultToEntry(
  entry: TabOutlineEntry,
  nextState: TabOutlineState,
  options?: {
    readonly resetExpanded?: boolean;
    readonly sourceSignature?: OutlineSourceSignature | null;
  },
): TabOutlineEntry {
  if (nextState.kind !== 'ok' && nextState.kind !== 'truncated') {
    return {
      ...entry,
      outlineState: nextState,
      sourceSignature: null,
      expandedIds: new Set<number>(),
      selectedNodeId: null,
      focusedNodeId: null,
      lastActivatedJump: null,
      isLoading: false,
    };
  }

  const { nodes } = nextState;
  const hadNodes = entry.outlineState.kind === 'ok' || entry.outlineState.kind === 'truncated';
  const nextExpanded = new Set<number>();

  if (options?.resetExpanded || !hadNodes) {
    const rootNode = nodes[0];
    if (rootNode && rootNode.childCount > 0) {
      nextExpanded.add(rootNode.id);
    }
  } else {
    for (const id of entry.expandedIds) {
      const node = nodes[id];
      if (node && node.childCount > 0) {
        nextExpanded.add(id);
      }
    }
    if (nextExpanded.size === 0) {
      const rootNode = nodes[0];
      if (rootNode && rootNode.childCount > 0) {
        nextExpanded.add(rootNode.id);
      }
    }
  }

  const fallbackId = nodes[0]?.id ?? null;
  const nextSelected =
    entry.selectedNodeId !== null && entry.selectedNodeId < nodes.length
      ? entry.selectedNodeId
      : null;
  const nextFocused =
    entry.focusedNodeId !== null && entry.focusedNodeId < nodes.length
      ? entry.focusedNodeId
      : (nextSelected ?? fallbackId);
  const nextJump =
    entry.lastActivatedJump && entry.lastActivatedJump.nodeId < nodes.length
      ? entry.lastActivatedJump
      : null;

  return {
    ...entry,
    outlineState: nextState,
    sourceSignature: options?.sourceSignature ?? null,
    expandedIds: nextExpanded,
    selectedNodeId: nextSelected,
    focusedNodeId: nextFocused,
    lastActivatedJump: nextJump,
    isLoading: false,
  };
}

/**
 * Precomputes per-node child IDs and sibling set metadata (`aria-setsize`, `aria-posinset`)
 * in a single O(N) iterative pass over pre-order `OutlineNode[]`.
 */
export function buildOutlineTreeMeta(
  nodes: readonly OutlineNode[],
): readonly OutlineTreeNodeMeta[] {
  const childLists: number[][] = Array.from({ length: nodes.length }, () => []);
  const topLevelIds: number[] = [];

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!node) {
      continue;
    }
    if (node.parentId === null) {
      topLevelIds.push(node.id);
    } else {
      const siblings = childLists[node.parentId];
      if (siblings) {
        siblings.push(node.id);
      }
    }
  }

  const meta: OutlineTreeNodeMeta[] = new Array<OutlineTreeNodeMeta>(nodes.length);

  for (let idx = 0; idx < topLevelIds.length; idx += 1) {
    const id = topLevelIds[idx];
    if (id === undefined) {
      continue;
    }
    meta[id] = {
      childIds: childLists[id] ?? [],
      setSize: topLevelIds.length,
      posInSet: idx + 1,
    };
  }

  for (let parentId = 0; parentId < nodes.length; parentId += 1) {
    const children = childLists[parentId];
    if (!children) {
      continue;
    }
    for (let idx = 0; idx < children.length; idx += 1) {
      const childId = children[idx];
      if (childId === undefined) {
        continue;
      }
      meta[childId] = {
        childIds: childLists[childId] ?? [],
        setSize: children.length,
        posInSet: idx + 1,
      };
    }
  }

  return meta;
}

/**
 * Iteratively flattens visible nodes in tree display order (`5,000+` nesting safe).
 */
export function flattenVisibleOutlineRows(
  nodes: readonly OutlineNode[],
  expandedIds: ReadonlySet<number>,
  precomputedMeta?: readonly OutlineTreeNodeMeta[],
): readonly VisibleOutlineRow[] {
  if (nodes.length === 0) {
    return [];
  }
  const meta = precomputedMeta ?? buildOutlineTreeMeta(nodes);
  const rows: VisibleOutlineRow[] = [];
  const stack: number[] = [];

  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (node && node.parentId === null) {
      stack.push(node.id);
    }
  }

  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined) {
      continue;
    }
    const node = nodes[id];
    const nodeMeta = meta[id];
    if (!node || !nodeMeta) {
      continue;
    }
    const hasChildren = nodeMeta.childIds.length > 0;
    const isExpanded = hasChildren && expandedIds.has(node.id);

    rows.push({
      node,
      level: node.depth,
      setSize: nodeMeta.setSize,
      posInSet: nodeMeta.posInSet,
      hasChildren,
      isExpanded,
    });

    if (isExpanded) {
      for (let i = nodeMeta.childIds.length - 1; i >= 0; i -= 1) {
        const childId = nodeMeta.childIds[i];
        if (childId !== undefined) {
          stack.push(childId);
        }
      }
    }
  }

  return rows;
}

function collectAncestorIds(nodes: readonly OutlineNode[], nodeId: number): readonly number[] {
  const ancestors: number[] = [];
  let cursor = nodes[nodeId]?.parentId ?? null;
  const visited = new Set<number>();

  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    ancestors.push(cursor);
    cursor = nodes[cursor]?.parentId ?? null;
  }

  return ancestors;
}

/**
 * Synchronizes tree selection and ancestor expansion with the editor caret offset.
 * No-ops while `treeHasFocus` is true so caret-driven sync never steals tree focus or
 * mutates expansion while the user is navigating inside the tree.
 */
export function syncEntrySelectionFromOffset(
  entry: TabOutlineEntry,
  offset: number,
  options: { readonly treeHasFocus: boolean },
): TabOutlineEntry {
  if (options.treeHasFocus) {
    return entry;
  }
  const nodes = getOutlineNodesList(entry.outlineState);
  if (nodes.length === 0) {
    return entry;
  }

  // If the caret just jumped to `node.startOffset` via Enter/click in the outline tree,
  // keep that activated node selected rather than jumping to its parent under `startOffset < offset`.
  if (
    entry.lastActivatedJump !== null &&
    entry.lastActivatedJump.offset === offset &&
    nodes[entry.lastActivatedJump.nodeId] !== undefined
  ) {
    const targetId = entry.lastActivatedJump.nodeId;
    const ancestors = collectAncestorIds(nodes, targetId);
    let nextExpanded = entry.expandedIds;
    if (ancestors.some((ancestorId) => !entry.expandedIds.has(ancestorId))) {
      const updated = new Set(entry.expandedIds);
      for (const ancestorId of ancestors) {
        updated.add(ancestorId);
      }
      nextExpanded = updated;
    }
    if (
      entry.selectedNodeId === targetId &&
      entry.focusedNodeId === targetId &&
      nextExpanded === entry.expandedIds
    ) {
      return entry;
    }
    return {
      ...entry,
      expandedIds: nextExpanded,
      selectedNodeId: targetId,
      focusedNodeId: targetId,
    };
  }

  const matched = findOutlineNodeAtOffset(nodes, offset);
  if (!matched) {
    const fallbackFocus = entry.focusedNodeId ?? nodes[0]?.id ?? null;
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

  const ancestors = collectAncestorIds(nodes, matched.id);
  let nextExpanded = entry.expandedIds;
  if (ancestors.some((ancestorId) => !entry.expandedIds.has(ancestorId))) {
    const updated = new Set(entry.expandedIds);
    for (const ancestorId of ancestors) {
      updated.add(ancestorId);
    }
    nextExpanded = updated;
  }

  if (
    entry.selectedNodeId === matched.id &&
    entry.focusedNodeId === matched.id &&
    entry.lastActivatedJump === null &&
    nextExpanded === entry.expandedIds
  ) {
    return entry;
  }

  return {
    ...entry,
    expandedIds: nextExpanded,
    selectedNodeId: matched.id,
    focusedNodeId: matched.id,
    lastActivatedJump: null,
  };
}

/**
 * Pure ARIA tree keyboard handler (`ArrowDown`, `ArrowUp`, `ArrowRight`, `ArrowLeft`,
 * `Home`, `End`, `Enter`).
 */
export function handleOutlineTreeKeyDown(
  entry: TabOutlineEntry,
  key: string,
  precomputedMeta?: readonly OutlineTreeNodeMeta[],
): OutlineKeyDownOutcome {
  const nodes = getOutlineNodesList(entry.outlineState);
  if (nodes.length === 0) {
    return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }

  const meta = precomputedMeta ?? buildOutlineTreeMeta(nodes);
  const rows = flattenVisibleOutlineRows(nodes, entry.expandedIds, meta);
  if (rows.length === 0) {
    return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }

  const currentId = entry.focusedNodeId ?? entry.selectedNodeId ?? rows[0]?.node.id ?? null;
  let currentIdx = rows.findIndex((row) => row.node.id === currentId);
  if (currentIdx < 0) {
    currentIdx = 0;
  }
  const currentRow = rows[currentIdx];
  if (!currentRow) {
    return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }

  switch (key) {
    case 'ArrowDown': {
      const nextRow = rows[currentIdx + 1];
      if (!nextRow) {
        return { nextEntry: entry, activateNodeOffset: null, handled: true };
      }
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: nextRow.node.id,
          selectedNodeId: nextRow.node.id,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'ArrowUp': {
      const prevRow = rows[currentIdx - 1];
      if (!prevRow) {
        return { nextEntry: entry, activateNodeOffset: null, handled: true };
      }
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: prevRow.node.id,
          selectedNodeId: prevRow.node.id,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'ArrowRight': {
      if (!currentRow.hasChildren) {
        return { nextEntry: entry, activateNodeOffset: null, handled: true };
      }
      if (!currentRow.isExpanded) {
        const nextExpanded = new Set(entry.expandedIds);
        nextExpanded.add(currentRow.node.id);
        return {
          nextEntry: {
            ...entry,
            expandedIds: nextExpanded,
            focusedNodeId: currentRow.node.id,
            selectedNodeId: currentRow.node.id,
          },
          activateNodeOffset: null,
          handled: true,
        };
      }
      const firstChildId = meta[currentRow.node.id]?.childIds[0];
      if (firstChildId === undefined) {
        return { nextEntry: entry, activateNodeOffset: null, handled: true };
      }
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: firstChildId,
          selectedNodeId: firstChildId,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'ArrowLeft': {
      if (currentRow.hasChildren && currentRow.isExpanded) {
        const nextExpanded = new Set(entry.expandedIds);
        nextExpanded.delete(currentRow.node.id);
        return {
          nextEntry: {
            ...entry,
            expandedIds: nextExpanded,
            focusedNodeId: currentRow.node.id,
            selectedNodeId: currentRow.node.id,
          },
          activateNodeOffset: null,
          handled: true,
        };
      }
      if (currentRow.node.parentId !== null) {
        return {
          nextEntry: {
            ...entry,
            focusedNodeId: currentRow.node.parentId,
            selectedNodeId: currentRow.node.parentId,
            lastActivatedJump: null,
          },
          activateNodeOffset: null,
          handled: true,
        };
      }
      return { nextEntry: entry, activateNodeOffset: null, handled: true };
    }

    case 'Home': {
      const firstRow = rows[0];
      if (!firstRow) {
        return { nextEntry: entry, activateNodeOffset: null, handled: true };
      }
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: firstRow.node.id,
          selectedNodeId: firstRow.node.id,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'End': {
      const lastRow = rows[rows.length - 1];
      if (!lastRow) {
        return { nextEntry: entry, activateNodeOffset: null, handled: true };
      }
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: lastRow.node.id,
          selectedNodeId: lastRow.node.id,
          lastActivatedJump: null,
        },
        activateNodeOffset: null,
        handled: true,
      };
    }

    case 'Enter': {
      const targetId = currentRow.node.id;
      const offset = currentRow.node.startOffset;
      return {
        nextEntry: {
          ...entry,
          focusedNodeId: targetId,
          selectedNodeId: targetId,
          lastActivatedJump: { nodeId: targetId, offset },
        },
        activateNodeOffset: offset,
        handled: true,
      };
    }

    default:
      return { nextEntry: entry, activateNodeOffset: null, handled: false };
  }
}

export function toggleOutlineNodeExpanded(entry: TabOutlineEntry, nodeId: number): TabOutlineEntry {
  const nodes = getOutlineNodesList(entry.outlineState);
  const target = nodes[nodeId];
  if (!target || target.childCount === 0) {
    return entry;
  }
  const nextExpanded = new Set(entry.expandedIds);
  if (nextExpanded.has(nodeId)) {
    nextExpanded.delete(nodeId);
  } else {
    nextExpanded.add(nodeId);
  }
  return {
    ...entry,
    expandedIds: nextExpanded,
    focusedNodeId: nodeId,
    selectedNodeId: nodeId,
  };
}

export function activateOutlineNode(
  entry: TabOutlineEntry,
  nodeId: number,
): { readonly nextEntry: TabOutlineEntry; readonly offset: number | null } {
  const nodes = getOutlineNodesList(entry.outlineState);
  const target = nodes[nodeId];
  if (!target) {
    return { nextEntry: entry, offset: null };
  }
  return {
    nextEntry: {
      ...entry,
      focusedNodeId: nodeId,
      selectedNodeId: nodeId,
      lastActivatedJump: { nodeId, offset: target.startOffset },
    },
    offset: target.startOffset,
  };
}

/**
 * Pure DOM-free virtual window calculation for flattened visible outline rows.
 * Below or at `threshold` (`OUTLINE_VIRTUALIZATION_THRESHOLD = 500`), returns a non-virtualized
 * full range (`isVirtualized: false`) so existing DOM structure and rendering remain unchanged.
 */
export function computeOutlineVirtualWindow(input: OutlineVirtualRangeInput): OutlineVirtualWindow {
  const threshold = Math.max(0, Math.floor(input.threshold ?? OUTLINE_VIRTUALIZATION_THRESHOLD));
  const totalCount =
    Number.isFinite(input.totalCount) && input.totalCount > 0 ? Math.floor(input.totalCount) : 0;
  const safeRowHeight =
    Number.isFinite(input.rowHeight) && input.rowHeight > 0
      ? input.rowHeight
      : OUTLINE_ROW_HEIGHT_PX;

  if (totalCount === 0) {
    return {
      isVirtualized: false,
      totalCount: 0,
      startIndex: 0,
      endIndex: -1,
      pinnedBeforeIndex: null,
      pinnedAfterIndex: null,
      topSpacerHeightPx: 0,
      bottomSpacerHeightPx: 0,
      totalHeightPx: 0,
    };
  }

  const totalHeightPx = totalCount * safeRowHeight;
  if (totalCount <= threshold) {
    return {
      isVirtualized: false,
      totalCount,
      startIndex: 0,
      endIndex: totalCount - 1,
      pinnedBeforeIndex: null,
      pinnedAfterIndex: null,
      topSpacerHeightPx: 0,
      bottomSpacerHeightPx: 0,
      totalHeightPx,
    };
  }

  const safeViewport =
    Number.isFinite(input.viewportHeight) && input.viewportHeight > 0 ? input.viewportHeight : 0;
  const safeOverscan =
    Number.isFinite(input.overscan) && input.overscan > 0 ? Math.floor(input.overscan) : 0;
  const rawScrollTop =
    Number.isFinite(input.scrollTop) && input.scrollTop > 0 ? input.scrollTop : 0;
  const maxScrollTop = Math.max(0, totalHeightPx - Math.max(safeViewport, safeRowHeight));
  const effectiveScrollTop = Math.min(rawScrollTop, maxScrollTop);

  const visibleStart = Math.max(
    0,
    Math.min(totalCount - 1, Math.floor(effectiveScrollTop / safeRowHeight)),
  );
  const visibleEnd =
    safeViewport > 0
      ? Math.max(
          visibleStart,
          Math.min(
            totalCount - 1,
            Math.ceil((effectiveScrollTop + safeViewport) / safeRowHeight) - 1,
          ),
        )
      : visibleStart;

  const startIndex = Math.max(0, visibleStart - safeOverscan);
  const endIndex = Math.min(totalCount - 1, visibleEnd + safeOverscan);

  const validPinned =
    input.pinnedIndex !== null &&
    Number.isInteger(input.pinnedIndex) &&
    input.pinnedIndex >= 0 &&
    input.pinnedIndex < totalCount
      ? input.pinnedIndex
      : null;

  const pinnedBeforeIndex = validPinned !== null && validPinned < startIndex ? validPinned : null;
  const pinnedAfterIndex = validPinned !== null && validPinned > endIndex ? validPinned : null;

  return {
    isVirtualized: true,
    totalCount,
    startIndex,
    endIndex,
    pinnedBeforeIndex,
    pinnedAfterIndex,
    topSpacerHeightPx: startIndex * safeRowHeight,
    bottomSpacerHeightPx: Math.max(0, (totalCount - 1 - endIndex) * safeRowHeight),
    totalHeightPx,
  };
}

/**
 * Computes the minimal `scrollTop` (`block: 'nearest'` semantics) needed to bring `rowIndex`
 * completely inside the scroll viewport, or `null` when already visible or non-scrollable.
 */
export function computeScrollTopForOutlineRow(input: ScrollToRowInput): number | null {
  if (
    !Number.isInteger(input.rowIndex) ||
    input.rowIndex < 0 ||
    input.rowIndex >= input.totalCount ||
    !Number.isFinite(input.viewportHeight) ||
    input.viewportHeight <= 0 ||
    !Number.isFinite(input.rowHeight) ||
    input.rowHeight <= 0
  ) {
    return null;
  }

  const stageTop = Number.isFinite(input.stageOffsetTop) ? Math.max(0, input.stageOffsetTop) : 0;
  const rowTop = stageTop + input.rowIndex * input.rowHeight;
  const rowBottom = rowTop + input.rowHeight;
  const viewTop = Number.isFinite(input.currentScrollTop) ? Math.max(0, input.currentScrollTop) : 0;
  const viewBottom = viewTop + input.viewportHeight;

  if (rowTop < viewTop) {
    return input.rowIndex === 0 && stageTop > 0 ? 0 : Math.max(0, rowTop);
  }
  if (rowBottom > viewBottom) {
    return Math.max(0, rowBottom - input.viewportHeight);
  }
  return null;
}
