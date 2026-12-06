/** Generic box-and-link diagram layout shared by the schema diagram and the dependency graph. */

export interface DiagramBoxInput {
  readonly id: string;
  readonly label: string;
  readonly sublabel?: string;
  /** Free-form style class (for example `element`, `choice`, `missing`). */
  readonly kind: string;
  /** Draw with a dashed outline (optional particles, unresolved targets). */
  readonly dashed?: boolean;
}

export interface DiagramLinkInput {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly dashed?: boolean;
}

export interface DiagramBox extends DiagramBoxInput {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DiagramLink extends DiagramLinkInput {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface DiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly boxes: readonly DiagramBox[];
  readonly links: readonly DiagramLink[];
}

export const DIAGRAM_CHAR_WIDTH = 7;
export const DIAGRAM_BOX_HEIGHT = 36;
export const DIAGRAM_COLUMN_GAP = 48;
export const DIAGRAM_ROW_GAP = 10;
export const DIAGRAM_MARGIN = 12;
export const DIAGRAM_MAX_LABEL_CHARS = 40;

function clip(text: string): string {
  return text.length > DIAGRAM_MAX_LABEL_CHARS
    ? `${text.slice(0, DIAGRAM_MAX_LABEL_CHARS - 1)}…`
    : text;
}

function boxWidth(box: DiagramBoxInput): number {
  const chars = Math.max(clip(box.label).length, clip(box.sublabel ?? '').length);
  return Math.max(72, chars * DIAGRAM_CHAR_WIDTH + 16);
}

/** Truncates a label for display (full text stays available in the text alternative). */
export function clipDiagramLabel(text: string): string {
  return clip(text);
}

export interface DiagramTreeInput extends DiagramBoxInput {
  readonly children: readonly DiagramTreeInput[];
}

/**
 * Lays a tree out left to right: one column per depth, leaves stacked top to bottom in order, each
 * parent vertically centred on its children. Links run from a parent's right edge to a child's left
 * edge. Iterative, so deep trees cannot overflow the call stack.
 */
export function layoutTreeDiagram(root: DiagramTreeInput): DiagramLayout {
  interface Item {
    readonly node: DiagramTreeInput;
    readonly depth: number;
    readonly parent: number;
    y: number;
    width: number;
  }
  const items: Item[] = [];
  const stack: { node: DiagramTreeInput; depth: number; parent: number }[] = [
    { node: root, depth: 0, parent: -1 },
  ];
  // Pre-order flatten with explicit parent indexes.
  while (stack.length > 0) {
    const top = stack.pop();
    if (top === undefined) break;
    const index = items.length;
    items.push({ ...top, y: 0, width: boxWidth(top.node) });
    for (let i = top.node.children.length - 1; i >= 0; i -= 1) {
      const child = top.node.children[i];
      if (child !== undefined) stack.push({ node: child, depth: top.depth + 1, parent: index });
    }
  }
  const childIndexes: number[][] = items.map(() => []);
  items.forEach((item, i) => {
    if (item.parent >= 0) childIndexes[item.parent]?.push(i);
  });
  const columnWidth: number[] = [];
  for (const item of items) {
    columnWidth[item.depth] = Math.max(columnWidth[item.depth] ?? 0, item.width);
  }
  const columnX: number[] = [];
  let x = DIAGRAM_MARGIN;
  columnWidth.forEach((w, d) => {
    columnX[d] = x;
    x += w + DIAGRAM_COLUMN_GAP;
  });
  // Assign y bottom-up (reverse pre-order visits children before parents).
  let nextLeafY = DIAGRAM_MARGIN;
  const rowStep = DIAGRAM_BOX_HEIGHT + DIAGRAM_ROW_GAP;
  const order = items.map((_, i) => i);
  const yOf: number[] = items.map(() => 0);
  // Leaves must be assigned in pre-order for stable top-to-bottom order.
  for (const i of order) {
    if ((childIndexes[i] ?? []).length === 0) {
      yOf[i] = nextLeafY;
      nextLeafY += rowStep;
    }
  }
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const kids = childIndexes[i] ?? [];
    if (kids.length > 0) {
      const first = yOf[kids[0] as number] ?? 0;
      const last = yOf[kids[kids.length - 1] as number] ?? 0;
      yOf[i] = (first + last) / 2;
    }
  }
  const boxes: DiagramBox[] = items.map((item, i) => ({
    ...item.node,
    x: columnX[item.depth] ?? DIAGRAM_MARGIN,
    y: yOf[i] ?? 0,
    width: columnWidth[item.depth] ?? item.width,
    height: DIAGRAM_BOX_HEIGHT,
  }));
  const links: DiagramLink[] = [];
  items.forEach((item, i) => {
    if (item.parent < 0) return;
    const p = boxes[item.parent];
    const c = boxes[i];
    if (!p || !c) return;
    links.push({
      from: p.id,
      to: c.id,
      x1: p.x + p.width,
      y1: p.y + p.height / 2,
      x2: c.x,
      y2: c.y + c.height / 2,
    });
  });
  return {
    width: x - DIAGRAM_COLUMN_GAP + DIAGRAM_MARGIN,
    height: Math.max(
      nextLeafY - DIAGRAM_ROW_GAP + DIAGRAM_MARGIN,
      DIAGRAM_BOX_HEIGHT + 2 * DIAGRAM_MARGIN,
    ),
    boxes,
    links,
  };
}

/**
 * Lays out a directed graph in layers (longest path from the sources, back edges ignored for
 * layering) from left to right. Every node appears once; edges between any two layers are drawn as
 * straight lines from the source's right edge to the target's left edge (back edges loop in the
 * opposite direction, which is visible but still readable). Deterministic for a given input order.
 */
export function layoutLayeredGraph(
  nodes: readonly DiagramBoxInput[],
  edges: readonly DiagramLinkInput[],
): DiagramLayout {
  const index = new Map<string, number>();
  nodes.forEach((n, i) => {
    if (!index.has(n.id)) index.set(n.id, i);
  });
  const adjacency: number[][] = nodes.map(() => []);
  for (const e of edges) {
    const a = index.get(e.from);
    const b = index.get(e.to);
    if (a !== undefined && b !== undefined && a !== b) adjacency[a]?.push(b);
  }
  // Mark back edges with an iterative DFS so cycles do not inflate layers.
  const state: number[] = nodes.map(() => 0);
  const forward: number[][] = nodes.map(() => []);
  for (let s = 0; s < nodes.length; s += 1) {
    if (state[s] !== 0) continue;
    const stack: { v: number; next: number }[] = [{ v: s, next: 0 }];
    state[s] = 1;
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top === undefined) break;
      const outs = adjacency[top.v] ?? [];
      if (top.next >= outs.length) {
        state[top.v] = 2;
        stack.pop();
        continue;
      }
      const w = outs[top.next] as number;
      top.next += 1;
      if (state[w] === 1) continue; // back edge
      forward[top.v]?.push(w);
      if (state[w] === 0) {
        state[w] = 1;
        stack.push({ v: w, next: 0 });
      }
    }
  }
  const layer: number[] = nodes.map(() => 0);
  // Relax in topological order of the forward (acyclic) graph.
  const indegree: number[] = nodes.map(() => 0);
  forward.forEach((outs) => outs.forEach((w) => (indegree[w] = (indegree[w] ?? 0) + 1)));
  const queue: number[] = [];
  indegree.forEach((d, i) => {
    if (d === 0) queue.push(i);
  });
  for (let q = 0; q < queue.length; q += 1) {
    const v = queue[q] as number;
    for (const w of forward[v] ?? []) {
      layer[w] = Math.max(layer[w] ?? 0, (layer[v] ?? 0) + 1);
      indegree[w] = (indegree[w] ?? 1) - 1;
      if (indegree[w] === 0) queue.push(w);
    }
  }
  const layers: number[][] = [];
  nodes.forEach((_, i) => {
    const l = layer[i] ?? 0;
    (layers[l] ??= []).push(i);
  });
  const columnWidth = layers.map((members) =>
    Math.max(72, ...(members ?? []).map((i) => boxWidth(nodes[i] as DiagramBoxInput))),
  );
  const columnX: number[] = [];
  let x = DIAGRAM_MARGIN;
  columnWidth.forEach((w, d) => {
    columnX[d] = x;
    x += w + DIAGRAM_COLUMN_GAP;
  });
  const rowStep = DIAGRAM_BOX_HEIGHT + DIAGRAM_ROW_GAP;
  const boxes: DiagramBox[] = [];
  const boxById = new Map<string, DiagramBox>();
  let maxRows = 0;
  layers.forEach((members, d) => {
    (members ?? []).forEach((i, row) => {
      const node = nodes[i] as DiagramBoxInput;
      const box: DiagramBox = {
        ...node,
        x: columnX[d] ?? DIAGRAM_MARGIN,
        y: DIAGRAM_MARGIN + row * rowStep,
        width: columnWidth[d] ?? 72,
        height: DIAGRAM_BOX_HEIGHT,
      };
      boxes.push(box);
      boxById.set(node.id, box);
    });
    maxRows = Math.max(maxRows, (members ?? []).length);
  });
  const links: DiagramLink[] = [];
  for (const e of edges) {
    const a = boxById.get(e.from);
    const b = boxById.get(e.to);
    if (!a || !b || a === b) continue;
    const backwards = b.x <= a.x;
    links.push({
      ...e,
      x1: backwards ? a.x : a.x + a.width,
      y1: a.y + a.height / 2,
      x2: backwards ? b.x + b.width : b.x,
      y2: b.y + b.height / 2,
    });
  }
  return {
    width: Math.max(x - DIAGRAM_COLUMN_GAP + DIAGRAM_MARGIN, 2 * DIAGRAM_MARGIN + 72),
    height: Math.max(
      maxRows * rowStep - DIAGRAM_ROW_GAP + 2 * DIAGRAM_MARGIN,
      DIAGRAM_BOX_HEIGHT + 2 * DIAGRAM_MARGIN,
    ),
    boxes,
    links,
  };
}

/**
 * Lays out boxes in given columns (left to right), each column centred vertically on the tallest
 * one, in the order given. Links run from `from`'s right edge to `to`'s left edge; a link inside one
 * column joins the two right edges. Used for "parents | centre | children" neighbourhood diagrams.
 */
export function layoutColumns(
  columns: readonly (readonly DiagramBoxInput[])[],
  edges: readonly DiagramLinkInput[],
): DiagramLayout {
  const rowStep = DIAGRAM_BOX_HEIGHT + DIAGRAM_ROW_GAP;
  const tallest = Math.max(1, ...columns.map((c) => c.length));
  const innerHeight = tallest * rowStep - DIAGRAM_ROW_GAP;
  const boxes: DiagramBox[] = [];
  const byId = new Map<string, DiagramBox>();
  let x = DIAGRAM_MARGIN;
  for (const column of columns) {
    const width = Math.max(72, ...column.map(boxWidth));
    const colHeight = column.length * rowStep - DIAGRAM_ROW_GAP;
    const top = DIAGRAM_MARGIN + (innerHeight - Math.max(colHeight, 0)) / 2;
    column.forEach((node, row) => {
      const box: DiagramBox = {
        ...node,
        x,
        y: top + row * rowStep,
        width,
        height: DIAGRAM_BOX_HEIGHT,
      };
      boxes.push(box);
      byId.set(node.id, box);
    });
    x += width + DIAGRAM_COLUMN_GAP;
  }
  const links: DiagramLink[] = [];
  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b || a === b) continue;
    const same = a.x === b.x;
    const back = b.x < a.x;
    links.push({
      ...e,
      x1: back ? a.x : a.x + a.width,
      y1: a.y + a.height / 2,
      x2: same ? b.x + b.width : back ? b.x + b.width : b.x,
      y2: b.y + b.height / 2,
    });
  }
  return {
    width: Math.max(x - DIAGRAM_COLUMN_GAP + DIAGRAM_MARGIN, 2 * DIAGRAM_MARGIN + 72),
    height: innerHeight + 2 * DIAGRAM_MARGIN,
    boxes,
    links,
  };
}
