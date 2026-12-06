import type { XsdIndex } from './xsdIndex';

/**
 * Neutral observations about an indexed schema, offered as prompts for a human reviewer. None of
 * them is a verdict: a case variant or similar name may be intentional, and an unreferenced
 * declaration may be an entry point for other documents.
 */
export interface XsdObservations {
  /** Groups of names that differ only by letter case (declarations and element names). */
  readonly caseVariants: readonly (readonly string[])[];
  /** Names declared under more than one declaration kind (for example an element and a type). */
  readonly crossKindNames: readonly { readonly name: string; readonly keys: readonly string[] }[];
  /** Pairs of similar (but not identical) element names. */
  readonly similarNames: readonly (readonly [string, string])[];
  /** Element names declared with more than one type. */
  readonly typeVariants: readonly { readonly name: string; readonly types: readonly string[] }[];
  /** Keys of declarations with no `xs:documentation`. */
  readonly undocumented: readonly string[];
  /** Keys of types, groups, and attribute groups that no other declaration refers to. */
  readonly unreferenced: readonly string[];
}

/** Levenshtein distance, giving up (returning `limit + 1`) once it must exceed `limit`. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const v = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length] ?? limit + 1;
}

export function findXsdObservations(index: XsdIndex, maxSimilarPairs = 300): XsdObservations {
  const allNames = new Set<string>([
    ...index.elementNames.keys(),
    ...index.decls.map((d) => d.name),
  ]);
  const byLower = new Map<string, string[]>();
  for (const n of allNames) {
    const k = n.toLowerCase();
    byLower.set(k, [...(byLower.get(k) ?? []), n]);
  }
  const caseVariants = [...byLower.values()]
    .filter((g) => g.length > 1)
    .map((g) => [...g].sort())
    .sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));

  const byName = new Map<string, string[]>();
  for (const d of index.decls) {
    byName.set(d.name, [...(byName.get(d.name) ?? []), d.key]);
  }
  const crossKindNames = [...byName.entries()]
    .filter(([, keys]) => keys.length > 1)
    .map(([name, keys]) => ({ name, keys }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const names = [...index.elementNames.keys()].filter((n) => n.length >= 3);
  const similar: [string, string][] = [];
  if (names.length <= 3000) {
    for (let i = 0; i < names.length && similar.length < maxSimilarPairs; i += 1) {
      for (let j = i + 1; j < names.length && similar.length < maxSimilarPairs; j += 1) {
        const a = names[i] as string;
        const b = names[j] as string;
        if (a.toLowerCase() === b.toLowerCase()) continue;
        const limit = Math.min(a.length, b.length) >= 6 ? 2 : 1;
        if (editDistance(a.toLowerCase(), b.toLowerCase(), limit) <= limit) similar.push([a, b]);
      }
    }
  }

  const typeVariants = [...index.elementNames.values()]
    .filter((e) => e.typeLabels.length > 1)
    .map((e) => ({ name: e.name, types: e.typeLabels }));

  const undocumented = index.decls.filter((d) => d.documentation === undefined).map((d) => d.key);
  const unreferenced = index.decls
    .filter(
      (d) =>
        d.kind !== 'element' &&
        d.kind !== 'attribute' &&
        d.usedBy.length === 0 &&
        d.derived.length === 0,
    )
    .map((d) => d.key);
  return {
    caseVariants,
    crossKindNames,
    similarNames: similar,
    typeVariants,
    undocumented,
    unreferenced,
  };
}

/** Character-level difference between two names, as a common prefix and suffix around the change. */
export interface NameDiff {
  readonly prefix: string;
  /** What `a` has in the middle (may be empty). */
  readonly a: string;
  /** What `b` has in the middle (may be empty). */
  readonly b: string;
  readonly suffix: string;
  /** Zero-based index of the first differing character. */
  readonly position: number;
}

/**
 * Compares two names by their longest common prefix and suffix. For names that differ by a case
 * change or a few characters this shows exactly which characters differ.
 */
export function diffNames(a: string, b: string): NameDiff {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p += 1;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) {
    s += 1;
  }
  return {
    prefix: a.slice(0, p),
    a: a.slice(p, a.length - s),
    b: b.slice(p, b.length - s),
    suffix: a.slice(a.length - s),
    position: p,
  };
}

/** A plain-text rendering such as `h[C|c]ontainer` (`∅` stands for no character). */
export function formatNameDiff(d: NameDiff): string {
  return `${d.prefix}[${d.a === '' ? '∅' : d.a}|${d.b === '' ? '∅' : d.b}]${d.suffix}`;
}
