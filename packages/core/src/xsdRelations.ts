import type { XsdDeclKind, XsdIndex, XsdUsageRole } from './xsdIndex';

/**
 * Relationship graphs over an {@link XsdIndex}, for exploring "who contains / extends / uses this".
 *
 * Two graphs are built from the same index:
 * - the **declaration graph** (nodes: global declarations such as `element:p`, `group:blockElements`,
 *   `complexType:inline`; edges: type use, element/group references, extension/restriction,
 *   substitution groups, attribute groups), which shows the schema's structural hubs, and
 * - the **element-name graph** (nodes: element names; edges: effective parent to child element),
 *   which shows what can really be written inside what, with groups and base types resolved.
 *
 * Every edge has a `user` (the declaration that references the other) and a `used` side, and a
 * display orientation: `parent` is drawn left of `child`. For containment kinds the user is the
 * parent; for `inherit` and `substitution` the base (used) is the parent.
 */

export type RelEdgeKind = 'child' | 'group' | 'inherit' | 'substitution' | 'attribute' | 'simple';

export const REL_EDGE_KINDS: readonly RelEdgeKind[] = [
  'child',
  'group',
  'inherit',
  'substitution',
  'attribute',
  'simple',
];

/** Edge kinds shown by default (the others are switched on by the reader). */
export const DEFAULT_REL_KINDS: readonly RelEdgeKind[] = ['child', 'group', 'inherit'];

export interface RelNode {
  readonly id: string;
  readonly label: string;
  /** Declaration kind (`element`, `group`, …) or `elementName`. */
  readonly kind: XsdDeclKind | 'elementName';
}

export interface RelEdge {
  /** The declaration that references the other one. */
  readonly user: string;
  readonly used: string;
  readonly kind: RelEdgeKind;
  readonly parent: string;
  readonly child: string;
}

export interface RelGraph {
  readonly nodes: ReadonlyMap<string, RelNode>;
  readonly edges: readonly RelEdge[];
  /** Edges by `parent` id and by `child` id, and by `used` id (for impact analysis). */
  readonly byParent: ReadonlyMap<string, readonly RelEdge[]>;
  readonly byChild: ReadonlyMap<string, readonly RelEdge[]>;
  readonly byUsed: ReadonlyMap<string, readonly RelEdge[]>;
}

const ROLE_KIND: Readonly<Record<XsdUsageRole, RelEdgeKind>> = {
  type: 'child',
  ref: 'child',
  group: 'group',
  base: 'inherit',
  substitutionGroup: 'substitution',
  attributeGroup: 'attribute',
  attributeType: 'attribute',
  memberType: 'simple',
  itemType: 'simple',
};

function makeEdge(user: string, used: string, kind: RelEdgeKind): RelEdge {
  const inverted = kind === 'inherit' || kind === 'substitution';
  return {
    user,
    used,
    kind,
    parent: inverted ? used : user,
    child: inverted ? user : used,
  };
}

function assemble(nodes: Map<string, RelNode>, edges: RelEdge[]): RelGraph {
  const byParent = new Map<string, RelEdge[]>();
  const byChild = new Map<string, RelEdge[]>();
  const byUsed = new Map<string, RelEdge[]>();
  const push = (m: Map<string, RelEdge[]>, k: string, e: RelEdge): void => {
    const list = m.get(k);
    if (list === undefined) m.set(k, [e]);
    else list.push(e);
  };
  for (const e of edges) {
    push(byParent, e.parent, e);
    push(byChild, e.child, e);
    push(byUsed, e.used, e);
  }
  return { nodes, edges, byParent, byChild, byUsed };
}

/** Declaration graph: one node per global declaration, edges from each declaration's `usedBy`. */
export function buildDeclGraph(index: XsdIndex): RelGraph {
  const nodes = new Map<string, RelNode>();
  for (const d of index.decls) nodes.set(d.key, { id: d.key, label: d.name, kind: d.kind });
  const edges: RelEdge[] = [];
  const seen = new Set<string>();
  for (const d of index.decls) {
    for (const u of d.usedBy) {
      if (!nodes.has(u.fromKey) || u.fromKey === d.key) continue;
      const kind = ROLE_KIND[u.role];
      const id = `${u.fromKey}\u0000${d.key}\u0000${kind}`;
      if (seen.has(id)) continue;
      seen.add(id);
      edges.push(makeEdge(u.fromKey, d.key, kind));
    }
  }
  return assemble(nodes, edges);
}

/** Element-name graph: effective parent to child element names (groups and base types resolved). */
export function buildNameGraph(index: XsdIndex): RelGraph {
  const nodes = new Map<string, RelNode>();
  for (const n of index.elementNames.keys()) nodes.set(n, { id: n, label: n, kind: 'elementName' });
  const edges: RelEdge[] = [];
  for (const info of index.elementNames.values()) {
    for (const c of info.children) {
      if (nodes.has(c) && c !== info.name) edges.push(makeEdge(info.name, c, 'child'));
    }
  }
  return assemble(nodes, edges);
}

const sorter = (graph: RelGraph) => (a: string, b: string) =>
  (graph.nodes.get(a)?.label ?? a).localeCompare(graph.nodes.get(b)?.label ?? b) ||
  a.localeCompare(b);

function parentsOf(graph: RelGraph, id: string, kinds: ReadonlySet<RelEdgeKind>): RelEdge[] {
  return (graph.byChild.get(id) ?? []).filter((e) => kinds.has(e.kind));
}

function childrenOf(graph: RelGraph, id: string, kinds: ReadonlySet<RelEdgeKind>): RelEdge[] {
  return (graph.byParent.get(id) ?? []).filter((e) => kinds.has(e.kind));
}

export interface NeighborhoodOptions {
  readonly kinds: ReadonlySet<RelEdgeKind>;
  /** How many steps to follow towards parents and towards children (default 1). */
  readonly depth?: number;
  /** At most this many neighbours are expanded per node and side; the rest are counted (default 12). */
  readonly maxPerNode?: number;
  /** Hard cap on the number of nodes (default 120). */
  readonly maxNodes?: number;
}

export interface Neighborhood {
  readonly center: string;
  /** Level of every shown node: negative on the parent side, positive on the child side, 0 centre. */
  readonly levels: ReadonlyMap<string, number>;
  readonly edges: readonly RelEdge[];
  /** Neighbours not shown, by the node they hang off, per side. */
  readonly hidden: ReadonlyMap<string, { readonly parents: number; readonly children: number }>;
  readonly truncated: boolean;
}

/** Nodes around `center`: parents to the left (negative levels), children to the right. */
export function neighborhood(
  graph: RelGraph,
  center: string,
  options: NeighborhoodOptions,
): Neighborhood {
  const depth = Math.max(1, Math.min(options.depth ?? 1, 4));
  const per = Math.max(1, options.maxPerNode ?? 12);
  const maxNodes = options.maxNodes ?? 120;
  const byName = sorter(graph);
  const levels = new Map<string, number>([[center, 0]]);
  const hidden = new Map<string, { parents: number; children: number }>();
  let truncated = false;
  const note = (id: string, side: 'parents' | 'children', n: number): void => {
    const cur = hidden.get(id) ?? { parents: 0, children: 0 };
    cur[side] += n;
    hidden.set(id, cur);
  };
  for (const side of ['parents', 'children'] as const) {
    const sign = side === 'parents' ? -1 : 1;
    let frontier = [center];
    for (let step = 1; step <= depth && frontier.length > 0; step += 1) {
      const next: string[] = [];
      for (const id of frontier) {
        const edges =
          side === 'parents'
            ? parentsOf(graph, id, options.kinds)
            : childrenOf(graph, id, options.kinds);
        const ids = [...new Set(edges.map((e) => (side === 'parents' ? e.parent : e.child)))]
          .filter((n) => !levels.has(n))
          .sort(byName);
        const shown = ids.slice(0, per);
        if (ids.length > shown.length) note(id, side, ids.length - shown.length);
        for (const n of shown) {
          if (levels.size >= maxNodes) {
            truncated = true;
            note(id, side, 1);
            continue;
          }
          levels.set(n, sign * step);
          next.push(n);
        }
      }
      frontier = next;
    }
  }
  const edges = graph.edges.filter(
    (e) => options.kinds.has(e.kind) && levels.has(e.parent) && levels.has(e.child),
  );
  return { center, levels, edges, hidden, truncated };
}

export interface RelPath {
  /** From a top-level node (no parents) down to the target. */
  readonly nodes: readonly string[];
  /** `kinds[i]` is the kind of the edge between `nodes[i]` and `nodes[i + 1]`. */
  readonly kinds: readonly RelEdgeKind[];
}

export interface AncestorPaths {
  readonly paths: readonly RelPath[];
  /** True when the path or step limit stopped the search before every path was found. */
  readonly truncated: boolean;
}

/**
 * Paths from top-level nodes down to `target`, shortest first (breadth first over parents; a node is
 * not repeated within a path, so cycles end). A node with no parents on the chosen kinds is a top.
 */
export function ancestorPaths(
  graph: RelGraph,
  target: string,
  options: {
    readonly kinds: ReadonlySet<RelEdgeKind>;
    readonly maxPaths?: number;
    readonly maxDepth?: number;
    readonly maxSteps?: number;
  },
): AncestorPaths {
  const maxPaths = options.maxPaths ?? 20;
  const maxDepth = options.maxDepth ?? 14;
  const maxSteps = options.maxSteps ?? 20_000;
  const byName = sorter(graph);
  const out: RelPath[] = [];
  let truncated = false;
  const queue: RelPath[] = [{ nodes: [target], kinds: [] }];
  let steps = 0;
  for (let q = 0; q < queue.length; q += 1) {
    const path = queue[q] as RelPath;
    steps += 1;
    if (steps > maxSteps) {
      truncated = true;
      break;
    }
    const head = path.nodes[0] as string;
    const edges = parentsOf(graph, head, options.kinds)
      .filter((e) => !path.nodes.includes(e.parent))
      .sort((a, b) => byName(a.parent, b.parent));
    if (edges.length === 0) {
      if (path.nodes.length > 1 || graph.nodes.has(head)) out.push(path);
      if (out.length >= maxPaths) {
        truncated = q < queue.length - 1;
        break;
      }
      continue;
    }
    if (path.nodes.length >= maxDepth) {
      truncated = true;
      continue;
    }
    for (const e of edges) {
      queue.push({ nodes: [e.parent, ...path.nodes], kinds: [e.kind, ...path.kinds] });
    }
  }
  return { paths: out, truncated };
}

export interface Impact {
  /** Every node affected, with its distance (steps) from the changed one; the start is 0. */
  readonly distances: ReadonlyMap<string, number>;
  readonly truncated: boolean;
}

/**
 * Declarations that depend on `start` directly or through other declarations: a group used by
 * types, a base type extended by other types, an element referenced by groups, and so on. Changing
 * `start` may change what these allow.
 */
export function impactOf(
  graph: RelGraph,
  start: string,
  options: { readonly kinds: ReadonlySet<RelEdgeKind>; readonly maxNodes?: number },
): Impact {
  const maxNodes = options.maxNodes ?? 5_000;
  const distances = new Map<string, number>([[start, 0]]);
  let truncated = false;
  const queue = [start];
  for (let q = 0; q < queue.length; q += 1) {
    const id = queue[q] as string;
    const dist = distances.get(id) as number;
    for (const e of graph.byUsed.get(id) ?? []) {
      if (!options.kinds.has(e.kind) || distances.has(e.user)) continue;
      if (distances.size >= maxNodes) {
        truncated = true;
        continue;
      }
      distances.set(e.user, dist + 1);
      queue.push(e.user);
    }
  }
  return { distances, truncated };
}

export interface HubRow {
  readonly id: string;
  readonly label: string;
  readonly kind: RelNode['kind'];
  /** Declarations that use it directly. */
  readonly directUsers: number;
  /** Declarations it uses directly. */
  readonly directUsed: number;
  /** Declarations that depend on it, directly or not (capped, see `capped`). */
  readonly impact: number;
  readonly capped: boolean;
}

/** Declarations ranked by how many others depend on them (the schema's hubs). */
export function hubRows(
  graph: RelGraph,
  options: { readonly kinds: ReadonlySet<RelEdgeKind>; readonly impactCap?: number },
): HubRow[] {
  const cap = options.impactCap ?? 2_000;
  const rows: HubRow[] = [];
  for (const node of graph.nodes.values()) {
    const users = new Set<string>();
    const used = new Set<string>();
    for (const e of graph.byUsed.get(node.id) ?? [])
      if (options.kinds.has(e.kind)) users.add(e.user);
    for (const e of graph.edges) {
      if (e.user === node.id && options.kinds.has(e.kind)) used.add(e.used);
    }
    if (users.size === 0 && used.size === 0) continue;
    const imp = impactOf(graph, node.id, { kinds: options.kinds, maxNodes: cap });
    rows.push({
      id: node.id,
      label: node.label,
      kind: node.kind,
      directUsers: users.size,
      directUsed: used.size,
      impact: imp.distances.size - 1,
      capped: imp.truncated,
    });
  }
  return rows.sort(
    (a, b) =>
      b.impact - a.impact ||
      b.directUsers - a.directUsers ||
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Adjacency matrix between two lists of nodes: `cells[r][c]` holds the edge kinds with
 * `user = rows[r]` and `used = cols[c]` (empty array when unrelated).
 */
export function relationMatrix(
  graph: RelGraph,
  rows: readonly string[],
  cols: readonly string[],
  kinds: ReadonlySet<RelEdgeKind>,
): RelEdgeKind[][][] {
  const colIndex = new Map(cols.map((c, i) => [c, i]));
  const cells: RelEdgeKind[][][] = rows.map(() => cols.map(() => []));
  const rowIndex = new Map(rows.map((r, i) => [r, i]));
  for (const e of graph.edges) {
    if (!kinds.has(e.kind)) continue;
    const r = rowIndex.get(e.user);
    const c = colIndex.get(e.used);
    if (r === undefined || c === undefined) continue;
    const cell = cells[r]?.[c];
    if (cell !== undefined && !cell.includes(e.kind)) cell.push(e.kind);
  }
  return cells;
}
