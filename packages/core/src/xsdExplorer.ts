import type { XsdDiagramNode, XsdFacet } from './xsdDiagram';

/**
 * Pure helpers behind the read-only schema explorer: ancestor chains and paths, filtering, the
 * visible row list of an expandable tree table, and "where else is this used" lookups. They operate
 * on the tree from `buildXsdDiagram`; nothing here touches the DOM.
 */

/** A row of the explorer tree table. */
export interface XsdExplorerRow {
  readonly node: XsdDiagramNode;
  /** Zero-based nesting depth within the shown rows. */
  readonly depth: number;
  readonly expandable: boolean;
  readonly expanded: boolean;
}

export interface XsdExplorerFilter {
  /** Case-insensitive substring searched in name, type, constraints, and documentation. */
  readonly text: string;
  /** Keep only elements and attributes that carry no `xs:documentation`. */
  readonly missingDocumentation: boolean;
}

export interface XsdUsage {
  /** `type`: another declaration with the same type; `name`: another element with the same name. */
  readonly reason: 'type' | 'name';
  readonly node: XsdDiagramNode;
  readonly path: string;
}

/** True for elements and attributes (the declarations a reader reviews), false for compositors etc. */
export function isDeclaration(node: XsdDiagramNode): boolean {
  return node.kind === 'element' || node.kind === 'attribute';
}

/** Ancestor chain from the root down to the node with `id`, or `undefined` when it is not in the tree. */
export function findNodePath(
  root: XsdDiagramNode,
  id: number,
): readonly XsdDiagramNode[] | undefined {
  const walk = (
    node: XsdDiagramNode,
    chain: readonly XsdDiagramNode[],
  ): XsdDiagramNode[] | undefined => {
    const next = [...chain, node];
    if (node.id === id) {
      return next;
    }
    for (const child of node.children) {
      const found = walk(child, next);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  return walk(root, []);
}

/** `/book/chapter/@id`-style path of a node chain; sequence/choice/all boxes are skipped. */
export function formatXsdPath(chain: readonly XsdDiagramNode[]): string {
  const parts = chain
    .filter((n) => n.kind === 'element' || n.kind === 'attribute' || n.kind === 'recursive')
    .map((n) => (n.kind === 'attribute' ? `@${n.label}` : n.label));
  return `/${parts.join('/')}`;
}

/** `1`, `0..1`, `1..*`: the particle cardinality in compact form. */
export function formatCardinality(node: Pick<XsdDiagramNode, 'minOccurs' | 'maxOccurs'>): string {
  const max = node.maxOccurs === 'unbounded' ? '*' : node.maxOccurs;
  return node.minOccurs === max ? node.minOccurs : `${node.minOccurs}..${max}`;
}

/** `enumeration: a | b; maxLength: 10`-style one-line summary of restriction facets. */
export function summarizeFacets(facets: readonly XsdFacet[]): string {
  const order: string[] = [];
  const grouped = new Map<string, string[]>();
  for (const f of facets) {
    const list = grouped.get(f.name);
    if (list === undefined) {
      order.push(f.name);
      grouped.set(f.name, [f.value]);
    } else {
      list.push(f.value);
    }
  }
  return order.map((name) => `${name}: ${(grouped.get(name) ?? []).join(' | ')}`).join('; ');
}

function searchText(node: XsdDiagramNode): string {
  return [
    node.label,
    node.typeLabel,
    node.baseType,
    node.fullDocumentation ?? node.documentation,
    node.typeDocumentation,
    node.defaultValue,
    node.fixedValue,
    node.facets === undefined ? undefined : summarizeFacets(node.facets),
  ]
    .filter((x): x is string => x !== undefined)
    .join('\n')
    .toLowerCase();
}

/**
 * Ids of the nodes to keep when `filter` is active: every match plus its ancestors (so a match is
 * shown in context). Returns `null` when the filter is empty (everything is shown).
 */
export function filterVisibleIds(
  root: XsdDiagramNode,
  filter: XsdExplorerFilter,
): { readonly visible: ReadonlySet<number>; readonly matches: number } | null {
  const text = filter.text.trim().toLowerCase();
  if (text === '' && !filter.missingDocumentation) {
    return null;
  }
  const visible = new Set<number>();
  let matches = 0;
  const walk = (node: XsdDiagramNode): boolean => {
    let keep =
      (text === '' || searchText(node).includes(text)) &&
      (!filter.missingDocumentation ||
        (isDeclaration(node) && node.fullDocumentation === undefined));
    if (keep) {
      matches += 1;
    }
    for (const child of node.children) {
      if (walk(child)) {
        keep = true;
      }
    }
    if (keep) {
      visible.add(node.id);
    }
    return keep;
  };
  walk(root);
  return { visible, matches };
}

export interface XsdExplorerRowOptions {
  /** Ids of nodes whose children are shown (ignored for every node when `expandAll` is true). */
  readonly expanded: ReadonlySet<number>;
  readonly expandAll?: boolean;
  /** Restrict rows to these ids (from `filterVisibleIds`). */
  readonly visible?: ReadonlySet<number> | null;
  /** Show only the ancestors of this node and its subtree. */
  readonly focusId?: number | null;
}

/** The rows of the tree table for the current expansion, filter, and focus. */
export function buildExplorerRows(
  root: XsdDiagramNode,
  options: XsdExplorerRowOptions,
): XsdExplorerRow[] {
  const rows: XsdExplorerRow[] = [];
  const visible = options.visible ?? null;
  const shown = (n: XsdDiagramNode): boolean => visible === null || visible.has(n.id);
  const walk = (node: XsdDiagramNode, depth: number): void => {
    if (!shown(node)) {
      return;
    }
    const kids = node.children.filter(shown);
    const expandable = kids.length > 0;
    const expanded = expandable && (options.expandAll === true || options.expanded.has(node.id));
    rows.push({ node, depth, expandable, expanded });
    if (expanded) {
      for (const k of kids) {
        walk(k, depth + 1);
      }
    }
  };
  const chain =
    options.focusId === undefined || options.focusId === null
      ? undefined
      : findNodePath(root, options.focusId);
  if (chain === undefined) {
    walk(root, 0);
    return rows;
  }
  chain.slice(0, -1).forEach((node, depth) => {
    rows.push({ node, depth, expandable: true, expanded: true });
  });
  const focus = chain[chain.length - 1];
  if (focus !== undefined) {
    walk(focus, chain.length - 1);
  }
  return rows;
}

/** Ids of every node that has children (for "expand all"). */
export function expandableIds(root: XsdDiagramNode): Set<number> {
  const ids = new Set<number>();
  const walk = (n: XsdDiagramNode): void => {
    if (n.children.length > 0) {
      ids.add(n.id);
    }
    n.children.forEach(walk);
  };
  walk(root);
  return ids;
}

/** Ids of nodes with children down to `depth` levels (root is level 0): the initial expansion. */
export function expandedToDepth(root: XsdDiagramNode, depth: number): Set<number> {
  const ids = new Set<number>();
  const walk = (n: XsdDiagramNode, level: number): void => {
    if (n.children.length > 0 && level < depth) {
      ids.add(n.id);
      n.children.forEach((c) => walk(c, level + 1));
    }
  };
  walk(root, 0);
  return ids;
}

/**
 * Other places in the shown tree that use the same type (any declaration) or share the element
 * name. The node itself is excluded; at most `limit` entries are returned.
 */
export function findUsages(root: XsdDiagramNode, target: XsdDiagramNode, limit = 200): XsdUsage[] {
  const out: XsdUsage[] = [];
  const typeKey =
    target.typeLabel !== undefined && isDeclaration(target)
      ? target.typeLabel.replace(/ \((recursive|external)\)$/, '')
      : undefined;
  const walk = (node: XsdDiagramNode, chain: readonly XsdDiagramNode[]): void => {
    if (out.length >= limit) {
      return;
    }
    const next = [...chain, node];
    if (node.id !== target.id && isDeclaration(node)) {
      const nodeType = node.typeLabel?.replace(/ \((recursive|external)\)$/, '');
      if (typeKey !== undefined && nodeType === typeKey && typeKey !== 'anyType') {
        out.push({ reason: 'type', node, path: formatXsdPath(next) });
      } else if (
        target.kind === 'element' &&
        node.kind === 'element' &&
        node.label === target.label
      ) {
        out.push({ reason: 'name', node, path: formatXsdPath(next) });
      }
    }
    for (const child of node.children) {
      walk(child, next);
    }
  };
  walk(root, []);
  return out;
}
