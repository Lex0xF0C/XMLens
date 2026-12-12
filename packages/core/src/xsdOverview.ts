import type { XsdDeclKind, XsdIndex, XsdModelNode } from './xsdIndex';
import { CONTENT_KINDS, type ContentKind, type LayerMap } from './xsdLayers';
import { suggestRootElements } from './xsdReach';

/**
 * A one-page summary of an indexed schema: size, root candidates and how much of the vocabulary
 * each reaches, the design style suggested by where names are global, content kinds, recursion,
 * and documentation coverage per kind and language. Counts only; nothing here is a verdict.
 * Pure and DOM-free.
 */

/**
 * Commonly used names for XSD design styles, from where element and type names are declared:
 * `russianDoll` (one global element, everything else nested and anonymous), `salamiSlice` (global
 * elements referenced by `ref`, anonymous types), `venetianBlind` (named global types, local
 * elements), `gardenOfEden` (global elements and named global types), `mixed` (none dominates).
 */
export type DesignStyle =
  'russianDoll' | 'salamiSlice' | 'venetianBlind' | 'gardenOfEden' | 'mixed';

export interface DesignStyleInfo {
  readonly style: DesignStyle;
  readonly globalElements: number;
  /** Local element declarations (particles with `name=`, not `ref=`). */
  readonly localElements: number;
  readonly namedComplexTypes: number;
  /** Elements (global or local) with an anonymous complex type. */
  readonly anonymousComplexTypes: number;
  /** Share of element declarations that are global, 0..1 (0 when there are none). */
  readonly globalElementShare: number;
  /** Share of complex types that are named, 0..1 (0 when there are none). */
  readonly namedTypeShare: number;
}

export interface OverviewRoot {
  readonly name: string;
  readonly key: string;
  /** Element names that can occur below this root (the root included). */
  readonly reach: number;
}

export interface DocCoverage {
  readonly kind: XsdDeclKind;
  readonly total: number;
  readonly documented: number;
}

export interface XsdOverview {
  readonly targetNamespace: string;
  /** Declarations per kind: in the main document and in the whole include/import closure. */
  readonly counts: readonly {
    readonly kind: XsdDeclKind;
    readonly main: number;
    readonly total: number;
  }[];
  readonly elementNames: number;
  readonly attributeNames: number;
  readonly style: DesignStyleInfo;
  /** Root candidates, widest reach first. */
  readonly roots: readonly OverviewRoot[];
  /** Element names per content kind (the kind used for layers). */
  readonly contentKinds: ReadonlyMap<ContentKind, number>;
  readonly recursiveNames: number;
  /** Element names that are declared with different content kinds in different places. */
  readonly varyingKindNames: number;
  readonly documentation: readonly DocCoverage[];
  /** Documentation passages per `xml:lang` (`''` = no language given), most first. */
  readonly languages: readonly { readonly lang: string; readonly count: number }[];
}

const KINDS: readonly XsdDeclKind[] = [
  'element',
  'complexType',
  'simpleType',
  'group',
  'attributeGroup',
  'attribute',
];

/** Thresholds for the design style: a share at or above `HIGH` counts as "mostly". */
const HIGH = 0.7;
const LOW = 0.3;

export function classifyDesignStyle(
  globalElementShare: number,
  namedTypeShare: number,
): DesignStyle {
  const elementsGlobal = globalElementShare >= HIGH;
  const elementsLocal = globalElementShare <= LOW;
  const typesNamed = namedTypeShare >= HIGH;
  const typesAnonymous = namedTypeShare <= LOW;
  if (elementsGlobal && typesNamed) return 'gardenOfEden';
  if (elementsGlobal && typesAnonymous) return 'salamiSlice';
  if (elementsLocal && typesNamed) return 'venetianBlind';
  if (elementsLocal && typesAnonymous) return 'russianDoll';
  return 'mixed';
}

function designStyle(index: XsdIndex): DesignStyleInfo {
  let localElements = 0;
  let anonymous = 0;
  const visit = (node: XsdModelNode | undefined, depth: number): void => {
    if (node === undefined || depth > 64) return;
    if (node.kind === 'sequence' || node.kind === 'choice' || node.kind === 'all') {
      for (const i of node.items) visit(i, depth + 1);
      return;
    }
    if (node.kind !== 'element' || node.ref) return;
    localElements += 1;
    if (node.content !== undefined) {
      anonymous += 1;
      visit(node.content.model, depth + 1);
    }
  };
  let globalElements = 0;
  let named = 0;
  for (const d of index.decls) {
    if (d.kind === 'element') {
      globalElements += 1;
      if (d.content !== undefined) anonymous += 1;
    }
    if (d.kind === 'complexType') named += 1;
    visit(d.content?.model, 0);
  }
  const elementTotal = globalElements + localElements;
  const typeTotal = named + anonymous;
  const globalElementShare = elementTotal === 0 ? 0 : globalElements / elementTotal;
  const namedTypeShare = typeTotal === 0 ? 0 : named / typeTotal;
  return {
    style: classifyDesignStyle(globalElementShare, namedTypeShare),
    globalElements,
    localElements,
    namedComplexTypes: named,
    anonymousComplexTypes: anonymous,
    globalElementShare,
    namedTypeShare,
  };
}

function reachOf(index: XsdIndex, root: string, cap: number): number {
  const seen = new Set<string>([root]);
  const queue = [root];
  while (queue.length > 0 && seen.size < cap) {
    const n = queue.shift() ?? '';
    for (const c of index.elementNames.get(n)?.children ?? []) {
      if (!seen.has(c) && index.elementNames.has(c)) {
        seen.add(c);
        queue.push(c);
      }
    }
  }
  return seen.size;
}

const LANG_PREFIX = /^\[([^\]]+)\] /;

/** Builds the summary; `layers` comes from `buildLayerMap(index)`. */
export function buildXsdOverview(index: XsdIndex, layers: LayerMap): XsdOverview {
  const counts = KINDS.map((kind) => {
    const all = index.decls.filter((d) => d.kind === kind);
    return { kind, main: all.filter((d) => d.inMain).length, total: all.length };
  });
  const cap = index.elementNames.size + 1;
  const roots = suggestRootElements(index)
    .map((name) => ({ name, key: `element:${name}`, reach: reachOf(index, name, cap) }))
    .sort((a, b) => b.reach - a.reach || a.name.localeCompare(b.name));

  const contentKinds = new Map<ContentKind, number>(CONTENT_KINDS.map((k) => [k, 0]));
  let recursiveNames = 0;
  let varyingKindNames = 0;
  for (const e of layers.entries) {
    contentKinds.set(e.kind, (contentKinds.get(e.kind) ?? 0) + 1);
    if (e.recursive) recursiveNames += 1;
    if (e.kinds.length > 1) varyingKindNames += 1;
  }

  const documentation = KINDS.map((kind) => {
    const all = index.decls.filter((d) => d.kind === kind);
    return {
      kind,
      total: all.length,
      documented: all.filter((d) => d.documentation !== undefined).length,
    };
  }).filter((c) => c.total > 0);

  const langs = new Map<string, number>();
  for (const d of index.decls) {
    if (d.documentation === undefined) continue;
    for (const passage of d.documentation.split('\n\n')) {
      const lang = LANG_PREFIX.exec(passage)?.[1] ?? '';
      langs.set(lang, (langs.get(lang) ?? 0) + 1);
    }
  }
  const languages = [...langs.entries()]
    .map(([lang, count]) => ({ lang, count }))
    .sort((a, b) => b.count - a.count || a.lang.localeCompare(b.lang));

  return {
    targetNamespace: index.targetNamespace,
    counts,
    elementNames: index.elementNames.size,
    attributeNames: index.attributeNames.size,
    style: designStyle(index),
    roots,
    contentKinds,
    recursiveNames,
    varyingKindNames,
    documentation,
    languages,
  };
}
