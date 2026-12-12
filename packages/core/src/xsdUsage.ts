import { checkWellFormedness } from './wellFormedness';
import type { XsdIndex } from './xsdIndex';
import { buildXmlTree, type XNode } from './xpath/xmlTree';

/**
 * Structure actually used by instance documents, set against what the schema allows: how often each
 * element name occurs, and for each parent/child pair how often, in how many parent elements, and at
 * most how many times within one parent. Names are compared by local name like the index. The
 * findings (never used, never more than one, always present, more than allowed, not declared under
 * that parent) are prompts for a review of the model, not validation results. Pure and DOM-free;
 * the texts are parsed in memory only.
 */

export interface ElementUsage {
  readonly count: number;
  /** Documents in which the name occurs. */
  readonly docs: number;
}

export interface PairUsage {
  readonly count: number;
  /** Parent elements that contain the child at least once. */
  readonly parents: number;
  /** Largest number of times the child occurs within one parent element. */
  readonly maxPerParent: number;
}

export interface InstanceUsage {
  readonly scanned: number;
  readonly skipped: number;
  readonly elements: ReadonlyMap<string, ElementUsage>;
  /** Keyed by `parent\u0000child`. */
  readonly pairs: ReadonlyMap<string, PairUsage>;
  /** Document element names and the number of documents that start with them. */
  readonly roots: ReadonlyMap<string, number>;
}

export const pairKey = (parent: string, child: string): string => `${parent}\u0000${child}`;

/** Scans well-formed instance texts; documents over `maxNodes` nodes are skipped. */
export function scanInstanceStructure(texts: readonly string[], maxNodes = 500_000): InstanceUsage {
  const elements = new Map<string, { count: number; docs: number }>();
  const pairs = new Map<string, { count: number; parents: number; maxPerParent: number }>();
  const roots = new Map<string, number>();
  let scanned = 0;
  let skipped = 0;
  for (const text of texts) {
    if (!checkWellFormedness(text).wellFormed) {
      skipped += 1;
      continue;
    }
    const tree = buildXmlTree(text, maxNodes);
    if (tree.truncated) {
      skipped += 1;
      continue;
    }
    scanned += 1;
    const seenInDoc = new Set<string>();
    const top = tree.document.children.find((c) => c.kind === 'element');
    if (top !== undefined) roots.set(top.localName, (roots.get(top.localName) ?? 0) + 1);
    const stack: XNode[] = top === undefined ? [] : [top];
    while (stack.length > 0) {
      const n = stack.pop() as XNode;
      const e = elements.get(n.localName) ?? { count: 0, docs: 0 };
      e.count += 1;
      if (!seenInDoc.has(n.localName)) {
        seenInDoc.add(n.localName);
        e.docs += 1;
      }
      elements.set(n.localName, e);
      const perChild = new Map<string, number>();
      for (const c of n.children) {
        if (c.kind !== 'element') continue;
        perChild.set(c.localName, (perChild.get(c.localName) ?? 0) + 1);
        stack.push(c);
      }
      for (const [child, times] of perChild) {
        const key = pairKey(n.localName, child);
        const p = pairs.get(key) ?? { count: 0, parents: 0, maxPerParent: 0 };
        p.count += times;
        p.parents += 1;
        p.maxPerParent = Math.max(p.maxPerParent, times);
        pairs.set(key, p);
      }
    }
  }
  return { scanned, skipped, elements, pairs, roots };
}

export type UsageFinding =
  'unused' | 'neverMoreThanOne' | 'alwaysPresent' | 'exceedsMax' | 'notDeclared' | 'none';

export interface UsageRow {
  readonly parent: string;
  readonly child: string;
  /** Declared bounds when the parent is a global element (otherwise unknown). */
  readonly declaredMin?: string;
  readonly declaredMax?: string;
  readonly count: number;
  readonly maxPerParent: number;
  /** Parent elements containing the child, and parent elements in total. */
  readonly presentIn: number;
  readonly parentCount: number;
  readonly finding: UsageFinding;
}

export interface UsageComparison {
  readonly rows: readonly UsageRow[];
  /** Declared element names that no scanned document uses. */
  readonly unusedNames: readonly string[];
  /** Element names in documents that the schema does not declare. */
  readonly undeclaredNames: readonly string[];
}

function boundsFor(index: XsdIndex, parent: string): Map<string, { min: string; max: string }> {
  const out = new Map<string, { min: string; max: string }>();
  const d = index.byKey.get(`element:${parent}`);
  for (const c of d?.children ?? []) out.set(c.name, { min: c.min, max: c.max });
  return out;
}

const asNumber = (max: string): number =>
  max === 'unbounded' ? Infinity : Number.parseInt(max, 10);

/** Sets the scanned structure against the schema; rows are sorted with findings first. */
export function compareUsage(index: XsdIndex, usage: InstanceUsage): UsageComparison {
  const rows: UsageRow[] = [];
  const pairsByParent = new Map<string, string[]>();
  for (const key of usage.pairs.keys()) {
    const [parent, child] = key.split('\u0000') as [string, string];
    const list = pairsByParent.get(parent) ?? [];
    list.push(child);
    pairsByParent.set(parent, list);
  }
  const parents = new Set<string>([...index.elementNames.keys(), ...pairsByParent.keys()]);
  for (const parent of parents) {
    const parentCount = usage.elements.get(parent)?.count ?? 0;
    if (parentCount === 0) continue;
    const info = index.elementNames.get(parent);
    const bounds = boundsFor(index, parent);
    const declared = new Set(info?.children ?? []);
    const wildcard = index.byKey.get(`element:${parent}`)?.hasWildcardChild === true;
    const children = new Set<string>([...declared, ...(pairsByParent.get(parent) ?? [])]);
    for (const child of children) {
      const p = usage.pairs.get(pairKey(parent, child));
      const b = bounds.get(child);
      const count = p?.count ?? 0;
      const maxPerParent = p?.maxPerParent ?? 0;
      const presentIn = p?.parents ?? 0;
      let finding: UsageFinding = 'none';
      if (!declared.has(child)) {
        finding = info === undefined || !wildcard ? 'notDeclared' : 'none';
      } else if (count === 0) {
        finding = 'unused';
      } else if (b !== undefined && maxPerParent > asNumber(b.max)) {
        finding = 'exceedsMax';
      } else if (b !== undefined && asNumber(b.max) > 1 && maxPerParent <= 1) {
        finding = 'neverMoreThanOne';
      } else if (b !== undefined && b.min === '0' && presentIn === parentCount) {
        finding = 'alwaysPresent';
      }
      rows.push({
        parent,
        child,
        ...(b !== undefined ? { declaredMin: b.min, declaredMax: b.max } : {}),
        count,
        maxPerParent,
        presentIn,
        parentCount,
        finding,
      });
    }
  }
  const order: Record<UsageFinding, number> = {
    notDeclared: 0,
    exceedsMax: 1,
    unused: 2,
    neverMoreThanOne: 3,
    alwaysPresent: 4,
    none: 5,
  };
  rows.sort(
    (a, b) =>
      order[a.finding] - order[b.finding] ||
      a.parent.localeCompare(b.parent) ||
      a.child.localeCompare(b.child),
  );
  const unusedNames = [...index.elementNames.keys()]
    .filter((n) => !usage.elements.has(n))
    .sort((a, b) => a.localeCompare(b));
  const undeclaredNames = [...usage.elements.keys()]
    .filter((n) => !index.elementNames.has(n))
    .sort((a, b) => a.localeCompare(b));
  return { rows, unusedNames, undeclaredNames };
}
