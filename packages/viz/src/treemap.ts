import type { OutlineNode } from '@xmlens/core';

export const DEFAULT_TREEMAP_WIDTH = 640;
export const DEFAULT_TREEMAP_HEIGHT = 480;
export const DEFAULT_TREEMAP_MAX_DEPTH = 12;
export const DEFAULT_TREEMAP_MAX_TILES = 120;
export const DEFAULT_TREEMAP_MIN_AREA = 400;

export interface TreemapOptions {
  /** Viewport width in SVG coordinate units (default: 640). */
  readonly width?: number;
  /** Viewport height in SVG coordinate units (default: 480). */
  readonly height?: number;
  /** Maximum 1-based element nesting depth expanded into child tiles (default: 12). */
  readonly maxDepth?: number;
  /** Maximum number of visible terminal tiles rendered before pruning smaller subtrees (default: 120). */
  readonly maxTiles?: number;
  /** Minimum estimated area in square coordinate units required to expand a child subtree (default: 400). */
  readonly minArea?: number;
}

export interface TreemapBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TreemapRect {
  readonly rectId: number;
  readonly parentRectId: number | null;
  readonly nodeId: number;
  readonly parentNodeId: number | null;
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly spanLength: number;
  readonly depth: number;
  readonly childCount: number;
  readonly omittedDescendantCount: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly area: number;
  readonly share: number;
  readonly isTerminal: boolean;
}

export interface TreemapLayoutResult {
  readonly status: 'empty' | 'ok';
  readonly width: number;
  readonly height: number;
  readonly rects: readonly TreemapRect[];
  readonly terminalRects: readonly TreemapRect[];
  readonly totalSpan: number;
  readonly totalNodes: number;
  readonly renderedNodes: number;
  readonly omittedCount: number;
  readonly omittedByDepth: number;
  readonly omittedByMinArea: number;
  readonly omittedByMaxTiles: number;
  readonly maxDepth: number;
  readonly effectiveMaxDepth: number;
  readonly truncated: boolean;
}

interface WeightedNodeItem {
  readonly nodeIndex: number;
  readonly weight: number;
}

interface MutableTreemapDraft {
  readonly rectId: number;
  readonly parentRectId: number | null;
  readonly nodeIndex: number;
  readonly bounds: TreemapBounds;
  readonly area: number;
  isTerminal: boolean;
  omittedDescendantCount: number;
}

function normalizePositiveFinite(raw: number | undefined, fallback: number, min: number): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(min, raw);
}

function normalizeIntLimit(raw: number | undefined, fallback: number, min: number): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(min, Math.floor(raw));
}

function getNodeSpanLength(node: OutlineNode): number {
  const raw = node.endOffset - node.startOffset;
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1;
}

function worstRowAspectRatio(areas: readonly number[], rowSum: number, sideLength: number): number {
  if (areas.length === 0 || rowSum <= 0 || sideLength <= 0) {
    return Infinity;
  }
  let maxA = 0;
  let minA = Infinity;
  for (let i = 0; i < areas.length; i += 1) {
    const a = areas[i] ?? 0;
    if (a > maxA) {
      maxA = a;
    }
    if (a < minA) {
      minA = a;
    }
  }
  if (minA <= 0) {
    return Infinity;
  }
  const s2 = rowSum * rowSum;
  const w2 = sideLength * sideLength;
  return Math.max((w2 * maxA) / s2, s2 / (w2 * minA));
}

interface StripPlacement {
  readonly nodeIndex: number;
  readonly bounds: TreemapBounds;
}

function layoutStrip(
  stripItems: readonly WeightedNodeItem[],
  stripAreas: readonly number[],
  stripSum: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  isFinalStrip: boolean,
): {
  readonly placements: readonly StripPlacement[];
  readonly nextRx: number;
  readonly nextRy: number;
  readonly nextRw: number;
  readonly nextRh: number;
} {
  const placements: StripPlacement[] = [];
  if (stripItems.length === 0) {
    return { placements, nextRx: rx, nextRy: ry, nextRw: rw, nextRh: rh };
  }

  const horizontalSlice = rw >= rh;
  if (horizontalSlice) {
    // Shorter edge is vertical (`rh`), so place a vertical column of width `colW` at `rx`.
    const colW = isFinalStrip ? rw : rh > 0 ? Math.min(rw, stripSum / rh) : 0;
    let curY = ry;
    const endY = ry + rh;
    for (let i = 0; i < stripItems.length; i += 1) {
      const item = stripItems[i];
      if (!item) {
        continue;
      }
      const isLast = i === stripItems.length - 1;
      const itemH = isLast
        ? Math.max(0, endY - curY)
        : stripSum > 0
          ? Math.max(0, Math.min(endY - curY, ((stripAreas[i] ?? 0) / stripSum) * rh))
          : 0;
      placements.push({
        nodeIndex: item.nodeIndex,
        bounds: {
          x: rx,
          y: curY,
          width: colW,
          height: itemH,
        },
      });
      curY += itemH;
    }
    return {
      placements,
      nextRx: rx + colW,
      nextRy: ry,
      nextRw: Math.max(0, rw - colW),
      nextRh: rh,
    };
  }

  // Shorter edge is horizontal (`rw`), so place a horizontal row of height `rowH` at `ry`.
  const rowH = isFinalStrip ? rh : rw > 0 ? Math.min(rh, stripSum / rw) : 0;
  let curX = rx;
  const endX = rx + rw;
  for (let i = 0; i < stripItems.length; i += 1) {
    const item = stripItems[i];
    if (!item) {
      continue;
    }
    const isLast = i === stripItems.length - 1;
    const itemW = isLast
      ? Math.max(0, endX - curX)
      : stripSum > 0
        ? Math.max(0, Math.min(endX - curX, ((stripAreas[i] ?? 0) / stripSum) * rw))
        : 0;
    placements.push({
      nodeIndex: item.nodeIndex,
      bounds: {
        x: curX,
        y: ry,
        width: itemW,
        height: rowH,
      },
    });
    curX += itemW;
  }
  return {
    placements,
    nextRx: rx,
    nextRy: ry + rowH,
    nextRw: rw,
    nextRh: Math.max(0, rh - rowH),
  };
}

/**
 * Iterative Bruls-Huizing-van Wijk squarified treemap partition over weighted items.
 * Strictly preserves parent area (`sum(child.area) === bounds.width * bounds.height`) and
 * guarantees every child rectangle fits inside `bounds`.
 */
function squarifyPartition(
  sortedItems: readonly WeightedNodeItem[],
  bounds: TreemapBounds,
): readonly StripPlacement[] {
  if (sortedItems.length === 0) {
    return [];
  }
  if (sortedItems.length === 1) {
    const only = sortedItems[0];
    return only ? [{ nodeIndex: only.nodeIndex, bounds }] : [];
  }

  const totalArea = bounds.width * bounds.height;
  let totalWeight = 0;
  for (let i = 0; i < sortedItems.length; i += 1) {
    totalWeight += sortedItems[i]?.weight ?? 0;
  }

  const scaledAreas = sortedItems.map((item) =>
    totalWeight > 0 ? (item.weight / totalWeight) * totalArea : totalArea / sortedItems.length,
  );

  const placements: StripPlacement[] = [];
  let rx = bounds.x;
  let ry = bounds.y;
  let rw = bounds.width;
  let rh = bounds.height;

  let rowItems: WeightedNodeItem[] = [];
  let rowAreas: number[] = [];
  let rowSum = 0;
  let idx = 0;

  while (idx < sortedItems.length) {
    const item = sortedItems[idx];
    const area = scaledAreas[idx] ?? 0;
    if (!item) {
      idx += 1;
      continue;
    }

    const shortSide = Math.min(rw, rh);
    if (shortSide <= 0) {
      // Degenerate zero-area remainder: place remaining items as zero-size rects inside bounds.
      for (let j = idx; j < sortedItems.length; j += 1) {
        const restItem = sortedItems[j];
        if (restItem) {
          placements.push({
            nodeIndex: restItem.nodeIndex,
            bounds: { x: rx, y: ry, width: 0, height: 0 },
          });
        }
      }
      rowItems = [];
      rowAreas = [];
      rowSum = 0;
      break;
    }

    if (rowItems.length === 0) {
      rowItems.push(item);
      rowAreas.push(area);
      rowSum = area;
      idx += 1;
      continue;
    }

    const currentWorst = worstRowAspectRatio(rowAreas, rowSum, shortSide);
    const candidateAreas = [...rowAreas, area];
    const candidateWorst = worstRowAspectRatio(candidateAreas, rowSum + area, shortSide);

    if (candidateWorst <= currentWorst) {
      rowItems.push(item);
      rowAreas.push(area);
      rowSum += area;
      idx += 1;
    } else {
      const strip = layoutStrip(rowItems, rowAreas, rowSum, rx, ry, rw, rh, false);
      for (let p = 0; p < strip.placements.length; p += 1) {
        const placement = strip.placements[p];
        if (placement) {
          placements.push(placement);
        }
      }
      rx = strip.nextRx;
      ry = strip.nextRy;
      rw = strip.nextRw;
      rh = strip.nextRh;
      rowItems = [];
      rowAreas = [];
      rowSum = 0;
    }
  }

  if (rowItems.length > 0) {
    const finalStrip = layoutStrip(rowItems, rowAreas, rowSum, rx, ry, rw, rh, true);
    for (let p = 0; p < finalStrip.placements.length; p += 1) {
      const placement = finalStrip.placements[p];
      if (placement) {
        placements.push(placement);
      }
    }
  }

  return placements;
}

/**
 * Computes an iterative, DOM-free squarified treemap layout from `@xmlens/core` `OutlineNode[]`.
 * Safe for `5,000+`-depth and ~1 MiB documents without call-stack recursion.
 */
export function buildTreemapLayout(
  nodes: readonly OutlineNode[],
  options?: TreemapOptions,
): TreemapLayoutResult {
  const width = normalizePositiveFinite(options?.width, DEFAULT_TREEMAP_WIDTH, 1);
  const height = normalizePositiveFinite(options?.height, DEFAULT_TREEMAP_HEIGHT, 1);
  const maxDepth = normalizeIntLimit(options?.maxDepth, DEFAULT_TREEMAP_MAX_DEPTH, 1);
  const maxTiles = normalizeIntLimit(options?.maxTiles, DEFAULT_TREEMAP_MAX_TILES, 1);
  const minArea = normalizePositiveFinite(options?.minArea, DEFAULT_TREEMAP_MIN_AREA, 0);

  if (nodes.length === 0) {
    return {
      status: 'empty',
      width,
      height,
      rects: [],
      terminalRects: [],
      totalSpan: 0,
      totalNodes: 0,
      renderedNodes: 0,
      omittedCount: 0,
      omittedByDepth: 0,
      omittedByMinArea: 0,
      omittedByMaxTiles: 0,
      maxDepth,
      effectiveMaxDepth: maxDepth,
      truncated: false,
    };
  }

  const n = nodes.length;
  const idToIndex = new Map<number, number>();
  for (let i = 0; i < n; i += 1) {
    const node = nodes[i];
    if (node) {
      idToIndex.set(node.id, i);
    }
  }

  const childrenByIndex: number[][] = Array.from({ length: n }, () => []);
  const topLevelIndices: number[] = [];
  let maxDepthObserved = 0;

  for (let i = 0; i < n; i += 1) {
    const node = nodes[i];
    if (!node) {
      continue;
    }
    if (node.depth > maxDepthObserved) {
      maxDepthObserved = node.depth;
    }
    if (node.parentId === null) {
      topLevelIndices.push(i);
    } else {
      const parentIdx = idToIndex.get(node.parentId);
      if (parentIdx !== undefined) {
        childrenByIndex[parentIdx]?.push(i);
      } else {
        topLevelIndices.push(i);
      }
    }
  }

  // Compute post-order subtree node counts iteratively (`5,000+` nesting safe).
  const postOrder: number[] = [];
  const visitStack: number[] = [];
  for (let i = topLevelIndices.length - 1; i >= 0; i -= 1) {
    const idx = topLevelIndices[i];
    if (idx !== undefined) {
      visitStack.push(idx);
    }
  }
  const visited = new Uint8Array(n);
  while (visitStack.length > 0) {
    const idx = visitStack.pop();
    if (idx === undefined || visited[idx]) {
      continue;
    }
    visited[idx] = 1;
    postOrder.push(idx);
    const kids = childrenByIndex[idx] ?? [];
    for (let k = kids.length - 1; k >= 0; k -= 1) {
      const kidIdx = kids[k];
      if (kidIdx !== undefined && !visited[kidIdx]) {
        visitStack.push(kidIdx);
      }
    }
  }

  const subtreeSizes = new Int32Array(n);
  subtreeSizes.fill(1);
  for (let p = postOrder.length - 1; p >= 0; p -= 1) {
    const idx = postOrder[p];
    if (idx === undefined) {
      continue;
    }
    const kids = childrenByIndex[idx] ?? [];
    let size = 1;
    for (let k = 0; k < kids.length; k += 1) {
      const kidIdx = kids[k];
      if (kidIdx !== undefined) {
        size += subtreeSizes[kidIdx] ?? 1;
      }
    }
    subtreeSizes[idx] = size;
  }

  let totalSpan = 0;
  const topWeighted: WeightedNodeItem[] = [];
  for (let i = 0; i < topLevelIndices.length; i += 1) {
    const nodeIndex = topLevelIndices[i];
    const node = nodeIndex !== undefined ? nodes[nodeIndex] : undefined;
    if (nodeIndex === undefined || !node) {
      continue;
    }
    const weight = getNodeSpanLength(node);
    totalSpan += weight;
    topWeighted.push({ nodeIndex, weight });
  }
  topWeighted.sort((a, b) => {
    if (b.weight !== a.weight) {
      return b.weight - a.weight;
    }
    return (nodes[a.nodeIndex]?.id ?? a.nodeIndex) - (nodes[b.nodeIndex]?.id ?? b.nodeIndex);
  });

  let omittedByDepth = 0;
  let omittedByMinArea = 0;
  let omittedByMaxTiles = 0;

  let keptTop = topWeighted;
  if (topWeighted.length > maxTiles) {
    keptTop = topWeighted.slice(0, maxTiles);
    for (let i = maxTiles; i < topWeighted.length; i += 1) {
      const skipped = topWeighted[i];
      if (skipped) {
        omittedByMaxTiles += subtreeSizes[skipped.nodeIndex] ?? 1;
      }
    }
  }

  const viewportBounds: TreemapBounds = { x: 0, y: 0, width, height };
  const topPlacements = squarifyPartition(keptTop, viewportBounds);
  const drafts: MutableTreemapDraft[] = [];
  const expandQueue: MutableTreemapDraft[] = [];

  for (let i = 0; i < topPlacements.length; i += 1) {
    const placement = topPlacements[i];
    if (!placement) {
      continue;
    }
    const area = placement.bounds.width * placement.bounds.height;
    const draft: MutableTreemapDraft = {
      rectId: drafts.length,
      parentRectId: null,
      nodeIndex: placement.nodeIndex,
      bounds: placement.bounds,
      area,
      isTerminal: true,
      omittedDescendantCount: 0,
    };
    drafts.push(draft);
    if ((childrenByIndex[placement.nodeIndex]?.length ?? 0) > 0) {
      expandQueue.push(draft);
    }
  }

  let currentTerminalCount = topPlacements.length;

  // Expand largest pending containers first so major sections receive detail before small siblings.
  while (expandQueue.length > 0) {
    let bestPos = 0;
    let bestArea = expandQueue[0]?.area ?? 0;
    for (let i = 1; i < expandQueue.length; i += 1) {
      const candidateArea = expandQueue[i]?.area ?? 0;
      if (candidateArea > bestArea) {
        bestArea = candidateArea;
        bestPos = i;
      }
    }
    const [parentDraft] = expandQueue.splice(bestPos, 1);
    if (!parentDraft) {
      continue;
    }

    const parentNode = nodes[parentDraft.nodeIndex];
    const kidIndices = childrenByIndex[parentDraft.nodeIndex] ?? [];
    if (!parentNode || kidIndices.length === 0) {
      continue;
    }

    if (parentNode.depth >= maxDepth) {
      const omitted = (subtreeSizes[parentDraft.nodeIndex] ?? 1) - 1;
      omittedByDepth += omitted;
      parentDraft.omittedDescendantCount += omitted;
      continue;
    }

    const weightedKids: WeightedNodeItem[] = [];
    let kidsWeightSum = 0;
    for (let i = 0; i < kidIndices.length; i += 1) {
      const kidIdx = kidIndices[i];
      const kidNode = kidIdx !== undefined ? nodes[kidIdx] : undefined;
      if (kidIdx === undefined || !kidNode) {
        continue;
      }
      const w = getNodeSpanLength(kidNode);
      kidsWeightSum += w;
      weightedKids.push({ nodeIndex: kidIdx, weight: w });
    }
    weightedKids.sort((a, b) => {
      if (b.weight !== a.weight) {
        return b.weight - a.weight;
      }
      return (nodes[a.nodeIndex]?.id ?? a.nodeIndex) - (nodes[b.nodeIndex]?.id ?? b.nodeIndex);
    });

    const areaOk: WeightedNodeItem[] = [];
    for (let i = 0; i < weightedKids.length; i += 1) {
      const item = weightedKids[i];
      if (!item) {
        continue;
      }
      const estArea = kidsWeightSum > 0 ? (item.weight / kidsWeightSum) * parentDraft.area : 0;
      if (estArea >= minArea) {
        areaOk.push(item);
      } else {
        const skippedCount = subtreeSizes[item.nodeIndex] ?? 1;
        omittedByMinArea += skippedCount;
        parentDraft.omittedDescendantCount += skippedCount;
      }
    }

    if (areaOk.length === 0) {
      // Undo per-child count? Already summed all kids in `subtreeSizes[parent] - 1` cleanly.
      parentDraft.isTerminal = true;
      continue;
    }

    const remainingBudget = Math.max(0, maxTiles - currentTerminalCount);
    const maxAllowedForParent = 1 + remainingBudget;

    if (areaOk.length > 1 && remainingBudget <= 0) {
      for (let i = 0; i < areaOk.length; i += 1) {
        const skipped = areaOk[i];
        if (skipped) {
          const skippedCount = subtreeSizes[skipped.nodeIndex] ?? 1;
          omittedByMaxTiles += skippedCount;
          parentDraft.omittedDescendantCount += skippedCount;
        }
      }
      parentDraft.isTerminal = true;
      continue;
    }

    let keptKids = areaOk;
    if (areaOk.length > maxAllowedForParent) {
      keptKids = areaOk.slice(0, maxAllowedForParent);
      for (let i = maxAllowedForParent; i < areaOk.length; i += 1) {
        const skipped = areaOk[i];
        if (skipped) {
          const skippedCount = subtreeSizes[skipped.nodeIndex] ?? 1;
          omittedByMaxTiles += skippedCount;
          parentDraft.omittedDescendantCount += skippedCount;
        }
      }
    }

    parentDraft.isTerminal = false;
    currentTerminalCount += keptKids.length - 1;

    const childPlacements = squarifyPartition(keptKids, parentDraft.bounds);
    for (let i = 0; i < childPlacements.length; i += 1) {
      const placement = childPlacements[i];
      if (!placement) {
        continue;
      }
      const childArea = placement.bounds.width * placement.bounds.height;
      const childDraft: MutableTreemapDraft = {
        rectId: drafts.length,
        parentRectId: parentDraft.rectId,
        nodeIndex: placement.nodeIndex,
        bounds: placement.bounds,
        area: childArea,
        isTerminal: true,
        omittedDescendantCount: 0,
      };
      drafts.push(childDraft);
      if ((childrenByIndex[placement.nodeIndex]?.length ?? 0) > 0) {
        expandQueue.push(childDraft);
      }
    }
  }

  const totalArea = width * height;
  const rects: TreemapRect[] = [];
  const terminalRects: TreemapRect[] = [];

  for (let i = 0; i < drafts.length; i += 1) {
    const draft = drafts[i];
    const node = draft ? nodes[draft.nodeIndex] : undefined;
    if (!draft || !node) {
      continue;
    }
    const spanLength = getNodeSpanLength(node);
    const rect: TreemapRect = {
      rectId: draft.rectId,
      parentRectId: draft.parentRectId,
      nodeId: node.id,
      parentNodeId: node.parentId,
      qname: node.qname,
      localName: node.localName,
      namespaceURI: node.namespaceURI,
      startOffset: node.startOffset,
      endOffset: node.endOffset,
      spanLength,
      depth: node.depth,
      childCount: node.childCount,
      omittedDescendantCount: draft.omittedDescendantCount,
      x: draft.bounds.x,
      y: draft.bounds.y,
      width: draft.bounds.width,
      height: draft.bounds.height,
      area: draft.area,
      share: totalArea > 0 ? draft.area / totalArea : 0,
      isTerminal: draft.isTerminal,
    };
    rects.push(rect);
    if (rect.isTerminal) {
      terminalRects.push(rect);
    }
  }

  const omittedCount = omittedByDepth + omittedByMinArea + omittedByMaxTiles;

  return {
    status: 'ok',
    width,
    height,
    rects,
    terminalRects,
    totalSpan,
    totalNodes: n,
    renderedNodes: rects.length,
    omittedCount,
    omittedByDepth,
    omittedByMinArea,
    omittedByMaxTiles,
    maxDepth: maxDepthObserved,
    effectiveMaxDepth: maxDepth,
    truncated: omittedCount > 0,
  };
}
