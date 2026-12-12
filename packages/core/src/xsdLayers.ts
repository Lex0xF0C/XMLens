import type { XsdContent, XsdDecl, XsdIndex, XsdModelNode } from './xsdIndex';
import { suggestRootElements } from './xsdReach';

/**
 * The "shape" of a document model: every element name classified by what its content holds
 * (elements only, text mixed with elements, a simple value, nothing) and by where it sits in the
 * structure (root, recursive hierarchy, container, block of text, inline text, value, marker).
 * The rules are deterministic (see `layerOf` in `buildLayerMap`) and the UI states them; the result
 * is a classification to read the model by, never a judgement. Pure and DOM-free.
 */

export type ContentKind = 'elementOnly' | 'mixed' | 'simple' | 'empty' | 'any';

export const CONTENT_KINDS: readonly ContentKind[] = [
  'elementOnly',
  'mixed',
  'simple',
  'empty',
  'any',
];

export type LayerId = 'root' | 'hierarchy' | 'container' | 'block' | 'inline' | 'value' | 'marker';

/** Layers from the top of a document down to its leaves. */
export const LAYER_ORDER: readonly LayerId[] = [
  'root',
  'hierarchy',
  'container',
  'block',
  'inline',
  'value',
  'marker',
];

export interface LayerEntry {
  readonly name: string;
  readonly layer: LayerId;
  /** Content kind used for the layer (the most common one when uses differ). */
  readonly kind: ContentKind;
  /** All content kinds found for the name (more than one when declarations differ). */
  readonly kinds: readonly ContentKind[];
  /** True when the name can contain itself, directly or through other elements. */
  readonly recursive: boolean;
  readonly parents: readonly string[];
  readonly children: readonly string[];
  readonly documented: boolean;
}

export interface LayerFlow {
  readonly from: LayerId;
  readonly to: LayerId;
  /** Number of distinct parent/child element-name pairs between the two layers. */
  readonly count: number;
}

export interface LayerMap {
  /** Entries in layer order, then by name. */
  readonly entries: readonly LayerEntry[];
  readonly byName: ReadonlyMap<string, LayerEntry>;
  readonly counts: ReadonlyMap<LayerId, number>;
  readonly flows: readonly LayerFlow[];
  /** Groups of element names that contain each other (largest first), each sorted by name. */
  readonly cycles: readonly (readonly string[])[];
  /** True when `maxCycles` cut the cycle list short. */
  readonly truncated: boolean;
}

const KIND_PRIORITY: Readonly<Record<ContentKind, number>> = {
  elementOnly: 0,
  mixed: 1,
  simple: 2,
  empty: 3,
  any: 4,
};

/** True when the model has an element, group, or wildcard particle that can occur. */
function modelHasParticles(node: XsdModelNode | undefined): boolean {
  if (node === undefined || node.max === '0') return false;
  if (node.kind === 'sequence' || node.kind === 'choice' || node.kind === 'all') {
    return node.items.some(modelHasParticles);
  }
  return true;
}

/**
 * Content kind of a complex content (anonymous or named). `owner` is the declaration that owns it,
 * whose effective children and wildcards (inherited ones included) count too.
 */
export function contentKindOf(
  content: XsdContent,
  owner?: Pick<XsdDecl, 'children' | 'hasWildcardChild'>,
): ContentKind {
  if (content.base?.simple === true) return 'simple';
  if (content.mixed) return 'mixed';
  const children = owner?.children.length ?? content.effective?.children.length ?? 0;
  if (children > 0 || owner?.hasWildcardChild === true || modelHasParticles(content.model)) {
    return 'elementOnly';
  }
  return 'empty';
}

/** Content kind of an element typed by `typeKey` / `typeLabel` (no anonymous content). */
export function contentKindOfType(
  index: XsdIndex,
  typeKey: string | undefined,
  typeLabel: string | undefined,
): ContentKind {
  if (typeKey !== undefined) {
    const t = index.byKey.get(typeKey);
    if (t?.kind === 'simpleType') return 'simple';
    if (t?.kind === 'complexType' && t.content !== undefined) {
      return contentKindOf(t.content, t);
    }
  }
  if (typeLabel === undefined) return 'any';
  const local = typeLabel.includes(':') ? typeLabel.slice(typeLabel.indexOf(':') + 1) : typeLabel;
  if (local === 'anyType') return 'any';
  // A built-in or unresolved simple type name.
  return 'simple';
}

function declKind(index: XsdIndex, d: XsdDecl): ContentKind {
  if (d.content !== undefined) return contentKindOf(d.content, d);
  if (d.typeKey === undefined && d.typeLabel === undefined && d.substitutionGroup !== undefined) {
    // A substitution group member without its own type takes the head's type.
    const head = index.byKey.get(`element:${d.substitutionGroup.replace(/^.*:/, '')}`);
    if (head !== undefined && head !== d) {
      return head.content !== undefined
        ? contentKindOf(head.content, head)
        : contentKindOfType(index, head.typeKey, head.typeLabel);
    }
  }
  return contentKindOfType(index, d.typeKey, d.typeLabel);
}

/** Content kinds per element name, from global elements and every local element particle. */
export function elementContentKinds(index: XsdIndex): Map<string, ContentKind[]> {
  const out = new Map<string, ContentKind[]>();
  const add = (name: string, kind: ContentKind): void => {
    const list = out.get(name);
    if (list === undefined) out.set(name, [kind]);
    else list.push(kind);
  };
  const visit = (node: XsdModelNode | undefined, depth: number): void => {
    if (node === undefined || depth > 64) return;
    if (node.kind === 'sequence' || node.kind === 'choice' || node.kind === 'all') {
      for (const i of node.items) visit(i, depth + 1);
      return;
    }
    if (node.kind !== 'element' || node.ref) return;
    if (node.content !== undefined) {
      add(node.name, contentKindOf(node.content));
      visit(node.content.model, depth + 1);
    } else {
      add(node.name, contentKindOfType(index, node.typeKey, node.typeLabel));
    }
  };
  for (const d of index.decls) {
    if (d.kind === 'element') add(d.name, declKind(index, d));
    visit(d.content?.model, 0);
  }
  return out;
}

function primaryKind(kinds: readonly ContentKind[]): ContentKind {
  const counts = new Map<ContentKind, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  let best: ContentKind = 'any';
  let bestCount = -1;
  for (const [k, c] of counts) {
    if (c > bestCount || (c === bestCount && KIND_PRIORITY[k] < KIND_PRIORITY[best])) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

/** Strongly connected components (Tarjan, iterative) of the element-name child graph. */
function recursiveGroups(names: readonly string[], children: (n: string) => readonly string[]) {
  const indexOf = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  let counter = 0;
  for (const start of names) {
    if (indexOf.has(start)) continue;
    const work: { node: string; next: number }[] = [{ node: start, next: 0 }];
    indexOf.set(start, counter);
    low.set(start, counter);
    counter += 1;
    stack.push(start);
    onStack.add(start);
    while (work.length > 0) {
      const frame = work[work.length - 1];
      if (frame === undefined) break;
      const kids = children(frame.node);
      if (frame.next < kids.length) {
        const child = kids[frame.next] ?? '';
        frame.next += 1;
        if (!indexOf.has(child)) {
          indexOf.set(child, counter);
          low.set(child, counter);
          counter += 1;
          stack.push(child);
          onStack.add(child);
          work.push({ node: child, next: 0 });
        } else if (onStack.has(child)) {
          low.set(frame.node, Math.min(low.get(frame.node) ?? 0, indexOf.get(child) ?? 0));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent !== undefined) {
        low.set(parent.node, Math.min(low.get(parent.node) ?? 0, low.get(frame.node) ?? 0));
      }
      if (low.get(frame.node) === indexOf.get(frame.node)) {
        const group: string[] = [];
        for (;;) {
          const n = stack.pop();
          if (n === undefined) break;
          onStack.delete(n);
          group.push(n);
          if (n === frame.node) break;
        }
        const only = group[0];
        if (group.length > 1 || (only !== undefined && children(only).includes(only))) {
          groups.push(group.sort((a, b) => a.localeCompare(b)));
        }
      }
    }
  }
  return groups;
}

export interface LayerOptions {
  /** Upper bound on listed cycles (default 200). */
  readonly maxCycles?: number;
}

/** Classifies every element name of the index into layers; see the module comment. */
export function buildLayerMap(index: XsdIndex, options: LayerOptions = {}): LayerMap {
  const maxCycles = options.maxCycles ?? 200;
  const kindsByName = elementContentKinds(index);
  const names = [...index.elementNames.keys()].sort((a, b) => a.localeCompare(b));
  const childrenOf = (n: string): readonly string[] =>
    (index.elementNames.get(n)?.children ?? []).filter((c) => index.elementNames.has(c));
  const parentsOf = (n: string): readonly string[] =>
    (index.elementNames.get(n)?.parents ?? []).filter((p) => index.elementNames.has(p));

  const groups = recursiveGroups(names, childrenOf);
  const recursive = new Set<string>();
  for (const g of groups) for (const n of g) recursive.add(n);
  const rootNames = new Set(suggestRootElements(index));

  const primary = new Map<string, ContentKind>();
  for (const n of names) primary.set(n, primaryKind(kindsByName.get(n) ?? ['any']));

  const layerOf = (n: string): LayerId => {
    const kind = primary.get(n) ?? 'any';
    if (rootNames.has(n) && parentsOf(n).length === 0) return 'root';
    switch (kind) {
      case 'elementOnly':
      case 'any':
        return recursive.has(n) ? 'hierarchy' : 'container';
      case 'mixed': {
        const parents = parentsOf(n);
        return parents.length > 0 && parents.every((p) => primary.get(p) === 'mixed')
          ? 'inline'
          : 'block';
      }
      case 'simple':
        return 'value';
      case 'empty':
        return 'marker';
    }
  };

  const entries: LayerEntry[] = names.map((n) => {
    const info = index.elementNames.get(n);
    return {
      name: n,
      layer: layerOf(n),
      kind: primary.get(n) ?? 'any',
      kinds: [...new Set<ContentKind>(kindsByName.get(n) ?? ['any'])].sort(
        (a, b) => KIND_PRIORITY[a] - KIND_PRIORITY[b],
      ),
      recursive: recursive.has(n),
      parents: [...parentsOf(n)].sort((a, b) => a.localeCompare(b)),
      children: [...childrenOf(n)].sort((a, b) => a.localeCompare(b)),
      documented: info?.documented ?? false,
    };
  });
  const rank = new Map(LAYER_ORDER.map((l, i) => [l, i]));
  entries.sort(
    (a, b) => (rank.get(a.layer) ?? 0) - (rank.get(b.layer) ?? 0) || a.name.localeCompare(b.name),
  );
  const byName = new Map(entries.map((e) => [e.name, e]));
  const counts = new Map<LayerId, number>(LAYER_ORDER.map((l) => [l, 0]));
  for (const e of entries) counts.set(e.layer, (counts.get(e.layer) ?? 0) + 1);

  const flowCounts = new Map<string, number>();
  for (const e of entries) {
    for (const c of e.children) {
      const to = byName.get(c)?.layer;
      if (to === undefined) continue;
      const id = `${e.layer}>${to}`;
      flowCounts.set(id, (flowCounts.get(id) ?? 0) + 1);
    }
  }
  const flows: LayerFlow[] = [];
  for (const [id, count] of flowCounts) {
    const [from, to] = id.split('>') as [LayerId, LayerId];
    flows.push({ from, to, count });
  }
  flows.sort(
    (a, b) =>
      (rank.get(a.from) ?? 0) - (rank.get(b.from) ?? 0) ||
      (rank.get(a.to) ?? 0) - (rank.get(b.to) ?? 0),
  );

  groups.sort((a, b) => b.length - a.length || (a[0] ?? '').localeCompare(b[0] ?? ''));
  return {
    entries,
    byName,
    counts,
    flows,
    cycles: groups.slice(0, maxCycles),
    truncated: groups.length > maxCycles,
  };
}
