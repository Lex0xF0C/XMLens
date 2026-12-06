import type { XsdDeclKind, XsdIndex } from './xsdIndex';
import { buildDeclGraph } from './xsdRelations';

/**
 * Reachability over the declarations of one indexed schema: starting from the root elements a
 * reader names, which global declarations can be reached through type use, element/group/attribute
 * group references, base types, and substitution groups, and which cannot. Everything is derived
 * from the written structure; types that are only reachable through `xsi:type` on an instance are
 * not followed, so an unreachable derived type is a candidate for review, never a verdict.
 * Pure and DOM-free; the limits are reported through `truncated`.
 */

export type ReachCategory = 'orphan' | 'dependsOnUnreachable';

export interface ReachItem {
  readonly key: string;
  readonly kind: XsdDeclKind;
  readonly name: string;
  readonly line?: number;
  readonly offset?: number;
  /** `orphan`: nothing refers to it. `dependsOnUnreachable`: every referrer is unreachable too. */
  readonly category: ReachCategory;
  /** Keys of the declarations that refer to this one (the evidence). */
  readonly referencedBy: readonly string[];
}

export interface UnusedType {
  readonly key: string;
  readonly kind: 'complexType' | 'simpleType';
  readonly name: string;
  readonly line?: number;
  readonly offset?: number;
  /** True when other types derive from it although nothing uses it as the type of a declaration. */
  readonly usedAsBase: boolean;
  /** Keys of the types that derive from it. */
  readonly derivedKeys: readonly string[];
}

export interface ReachResult {
  /** Keys of the root elements that were found. */
  readonly roots: readonly string[];
  /** Root names that match no global element. */
  readonly unknownRoots: readonly string[];
  readonly reachedCount: number;
  readonly totalCount: number;
  /** Declarations not reached from the roots, orphans first. */
  readonly unreachable: readonly ReachItem[];
  /** Types that no declaration uses as its type. Independent of the roots. */
  readonly unusedTypes: readonly UnusedType[];
  readonly truncated: boolean;
}

export interface ReachOptions {
  /** Upper bound on listed items per list (default 1000). */
  readonly maxItems?: number;
}

/** Global elements that nothing refers to: the natural candidates for root elements. */
export function suggestRootElements(index: XsdIndex): string[] {
  const names: string[] = [];
  for (const d of index.decls) {
    if (d.kind !== 'element') continue;
    if (!d.usedBy.some((u) => u.fromKey !== d.key)) names.push(d.name);
  }
  return names.sort((a, b) => a.localeCompare(b));
}

const KIND_ORDER: Readonly<Record<XsdDeclKind, number>> = {
  element: 0,
  complexType: 1,
  simpleType: 2,
  group: 3,
  attributeGroup: 4,
  attribute: 5,
};

export function analyzeReachability(
  index: XsdIndex,
  rootNames: readonly string[],
  options: ReachOptions = {},
): ReachResult {
  const max = options.maxItems ?? 1000;
  let truncated = false;
  const graph = buildDeclGraph(index);

  const roots: string[] = [];
  const unknownRoots: string[] = [];
  for (const n of rootNames) {
    const key = `element:${n}`;
    if (index.byKey.has(key)) {
      if (!roots.includes(key)) roots.push(key);
    } else if (!unknownRoots.includes(n)) unknownRoots.push(n);
  }

  const reached = new Set<string>(roots);
  const queue = [...roots];
  while (queue.length > 0) {
    const id = queue.pop() as string;
    // What this declaration refers to.
    for (const e of graph.byParent.get(id) ?? []) {
      // `parent` is the user for containment kinds and the used base for inherit/substitution.
      if (e.user === id && !reached.has(e.used)) {
        reached.add(e.used);
        queue.push(e.used);
      }
    }
    for (const e of graph.byChild.get(id) ?? []) {
      if (e.user === id && !reached.has(e.used)) {
        reached.add(e.used);
        queue.push(e.used);
      }
    }
    // A reached substitution head makes its members reachable.
    for (const e of graph.byUsed.get(id) ?? []) {
      if (e.kind === 'substitution' && !reached.has(e.user)) {
        reached.add(e.user);
        queue.push(e.user);
      }
    }
  }

  const unreachable: ReachItem[] = [];
  if (roots.length > 0) {
    for (const d of index.decls) {
      if (reached.has(d.key)) continue;
      const referencedBy = [
        ...new Set(d.usedBy.map((u) => u.fromKey).filter((k) => k !== d.key)),
      ].sort();
      unreachable.push({
        key: d.key,
        kind: d.kind,
        name: d.name,
        ...(d.line !== undefined ? { line: d.line } : {}),
        ...(d.offset !== undefined ? { offset: d.offset } : {}),
        category: referencedBy.length === 0 ? 'orphan' : 'dependsOnUnreachable',
        referencedBy,
      });
    }
    unreachable.sort(
      (a, b) =>
        (a.category === b.category ? 0 : a.category === 'orphan' ? -1 : 1) ||
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        a.name.localeCompare(b.name),
    );
  }

  const unusedTypes: UnusedType[] = [];
  const TYPE_ROLES = new Set(['type', 'attributeType', 'memberType', 'itemType']);
  for (const d of index.decls) {
    if (d.kind !== 'complexType' && d.kind !== 'simpleType') continue;
    if (d.usedBy.some((u) => TYPE_ROLES.has(u.role) && u.fromKey !== d.key)) continue;
    unusedTypes.push({
      key: d.key,
      kind: d.kind,
      name: d.name,
      ...(d.line !== undefined ? { line: d.line } : {}),
      ...(d.offset !== undefined ? { offset: d.offset } : {}),
      usedAsBase: d.usedBy.some((u) => u.role === 'base'),
      derivedKeys: d.derived,
    });
  }
  unusedTypes.sort((a, b) => a.name.localeCompare(b.name));

  if (unreachable.length > max || unusedTypes.length > max) truncated = true;
  return {
    roots,
    unknownRoots,
    reachedCount: reached.size,
    totalCount: index.decls.length,
    unreachable: unreachable.slice(0, max),
    unusedTypes: unusedTypes.slice(0, max),
    truncated,
  };
}
