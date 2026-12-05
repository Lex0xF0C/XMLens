import { summarizeFacets } from './xsdExplorer';
import type { XsdAttributeUse, XsdChildRef, XsdDecl, XsdIndex } from './xsdIndex';

export type CompareStatus = 'same' | 'differs' | 'onlyA' | 'onlyB';

export interface CompareSide {
  readonly type?: string;
  /** Compact occurrence such as `1`, `0..1`, `0..*` (children) . */
  readonly occurrence?: string;
  readonly use?: 'required' | 'optional';
  readonly constraints?: string;
}

export interface CompareRow {
  readonly name: string;
  readonly status: CompareStatus;
  readonly a?: CompareSide;
  readonly b?: CompareSide;
}

export interface XsdComparison {
  readonly children: readonly CompareRow[];
  readonly attributes: readonly CompareRow[];
  readonly facets: readonly CompareRow[];
  readonly modelA?: string;
  readonly modelB?: string;
  readonly counts: Readonly<Record<CompareStatus, number>>;
}

function occ(c: XsdChildRef): string {
  const max = c.max === 'unbounded' ? '*' : c.max;
  return c.min === max ? c.min : `${c.min}..${max}`;
}

function constraintsOf(a: XsdAttributeUse): string {
  const parts: string[] = [];
  if (a.facets !== undefined && a.facets.length > 0) parts.push(summarizeFacets(a.facets));
  if (a.defaultValue !== undefined) parts.push(`default: ${a.defaultValue}`);
  if (a.fixedValue !== undefined) parts.push(`fixed: ${a.fixedValue}`);
  return parts.join('; ');
}

function sameSide(a: CompareSide, b: CompareSide): boolean {
  return (
    a.type === b.type &&
    a.occurrence === b.occurrence &&
    a.use === b.use &&
    a.constraints === b.constraints
  );
}

function merge(
  a: ReadonlyMap<string, CompareSide>,
  b: ReadonlyMap<string, CompareSide>,
): CompareRow[] {
  const names = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x.localeCompare(y));
  return names.map((name) => {
    const sa = a.get(name);
    const sb = b.get(name);
    const status: CompareStatus =
      sa === undefined
        ? 'onlyB'
        : sb === undefined
          ? 'onlyA'
          : sameSide(sa, sb)
            ? 'same'
            : 'differs';
    return {
      name,
      status,
      ...(sa !== undefined ? { a: sa } : {}),
      ...(sb !== undefined ? { b: sb } : {}),
    };
  });
}

/** Side-by-side comparison of the effective children, attributes, and facets of two declarations. */
export function compareXsdDecls(a: XsdDecl, b: XsdDecl): XsdComparison {
  const kids = (d: XsdDecl): Map<string, CompareSide> =>
    new Map(
      d.children.map((c) => [
        c.name,
        { ...(c.typeLabel !== undefined ? { type: c.typeLabel } : {}), occurrence: occ(c) },
      ]),
    );
  const attrs = (d: XsdDecl): Map<string, CompareSide> =>
    new Map(
      d.attributes.map((x) => [
        x.name,
        {
          ...(x.typeLabel !== undefined ? { type: x.typeLabel } : {}),
          use: x.required ? ('required' as const) : ('optional' as const),
          ...(constraintsOf(x) !== '' ? { constraints: constraintsOf(x) } : {}),
        },
      ]),
    );
  const facets = (d: XsdDecl): Map<string, CompareSide> => {
    const m = new Map<string, string[]>();
    for (const f of d.simple?.facets ?? []) m.set(f.name, [...(m.get(f.name) ?? []), f.value]);
    return new Map([...m].map(([k, v]) => [k, { constraints: v.join(' | ') }]));
  };
  const children = merge(kids(a), kids(b));
  const attributes = merge(attrs(a), attrs(b));
  const facetRows = merge(facets(a), facets(b));
  const counts: Record<CompareStatus, number> = { same: 0, differs: 0, onlyA: 0, onlyB: 0 };
  for (const r of [...children, ...attributes, ...facetRows]) counts[r.status] += 1;
  return {
    children,
    attributes,
    facets: facetRows,
    ...(a.modelText !== undefined ? { modelA: a.modelText } : {}),
    ...(b.modelText !== undefined ? { modelB: b.modelText } : {}),
    counts,
  };
}

export interface SimilarPair {
  readonly a: string;
  readonly b: string;
  /** Jaccard similarity of the two declarations' child and attribute names, 0..1. */
  readonly similarity: number;
  readonly common: number;
  readonly onlyA: number;
  readonly onlyB: number;
}

/**
 * Pairs of complex types with a similar set of children and attributes: candidates a reviewer may
 * want to merge, share a base for, or distinguish more clearly. Pairs where one type derives from
 * the other are skipped (sharing is expected there). Not a verdict.
 */
export function findSimilarDecls(
  index: XsdIndex,
  options: { minSimilarity?: number; limit?: number; minMembers?: number } = {},
): SimilarPair[] {
  const min = options.minSimilarity ?? 0.6;
  const minMembers = options.minMembers ?? 3;
  const items = index.decls
    .filter((d) => d.kind === 'complexType')
    .map((d) => ({
      key: d.key,
      base: d.content?.base?.key,
      set: new Set([
        ...d.children.map((c) => c.name),
        ...d.attributes.filter((x) => !x.wildcard).map((x) => `@${x.name}`),
      ]),
    }))
    .filter((i) => i.set.size >= minMembers)
    .slice(0, 3000);
  const out: SimilarPair[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const x = items[i];
    if (x === undefined) continue;
    for (let j = i + 1; j < items.length; j += 1) {
      const y = items[j];
      if (y === undefined || x.base === y.key || y.base === x.key) continue;
      let common = 0;
      for (const n of x.set) if (y.set.has(n)) common += 1;
      const union = x.set.size + y.set.size - common;
      const similarity = union === 0 ? 0 : common / union;
      if (similarity >= min) {
        out.push({
          a: x.key,
          b: y.key,
          similarity,
          common,
          onlyA: x.set.size - common,
          onlyB: y.set.size - common,
        });
      }
    }
  }
  return out
    .sort((p, q) => q.similarity - p.similarity || p.a.localeCompare(q.a))
    .slice(0, options.limit ?? 100);
}
