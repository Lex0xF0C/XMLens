import { findOutlineNodeAtOffset, type OutlineNode } from '@xmlens/core';
import type { WorkerOutlineCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';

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

export const OUTLINE_DEBOUNCE_MS = 100;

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
        ? { kind: 'too-large', limitMb: 1 }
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
