import { checkWellFormedness } from './wellFormedness';
import { buildXmlTree, type XNode } from './xpath/xmlTree';
import type { XsdDecl, XsdIndex } from './xsdIndex';

/**
 * Controlled vocabularies of a schema (simple types with `xs:enumeration`) set against the values
 * that instance documents actually use for the attributes typed by them. Attributes are matched by
 * local name (the index does not tell apart same-named attributes on different elements), so a
 * result is a prompt for review. Pure and DOM-free; instance text is read from memory only.
 */

export interface EnumerationType {
  readonly key: string;
  readonly name: string;
  /** False for types that come from an imported or included document. */
  readonly inMain: boolean;
  readonly values: readonly string[];
  /** Names of attributes (declared anywhere in the index) whose type is this simple type. */
  readonly attributes: readonly string[];
}

/** Simple types that restrict a base by enumeration, with the attributes typed by them. */
export function listEnumerationTypes(index: XsdIndex): EnumerationType[] {
  const out: EnumerationType[] = [];
  for (const d of index.decls) {
    if (d.kind !== 'simpleType') continue;
    const values = (d.simple?.facets ?? [])
      .filter((f) => f.name === 'enumeration')
      .map((f) => f.value);
    if (values.length === 0) continue;
    out.push({
      key: d.key,
      name: d.name,
      inMain: d.inMain,
      values,
      attributes: attributesTypedBy(d),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function attributesTypedBy(d: XsdDecl): string[] {
  const names = new Set<string>();
  for (const u of d.usedBy) {
    if (u.role !== 'attributeType') continue;
    // A global attribute is its own owner; a local one is named by `via`.
    const name = u.via ?? u.fromKey.replace(/^attribute:/, '');
    if (name !== '') names.add(name);
  }
  return [...names].sort();
}

/** Attribute name to value to count. */
export type AttributeUsage = Map<string, Map<string, number>>;

export interface ScanResult {
  readonly usage: AttributeUsage;
  /** Documents that could not be scanned (not well-formed or over the node limit). */
  readonly skipped: number;
  readonly scanned: number;
}

/**
 * Counts the values of the named attributes (by local name, any namespace) in each instance text.
 * Documents that are not well-formed, or exceed `maxNodes`, are skipped and counted.
 */
export function scanAttributeValues(
  texts: readonly string[],
  names: ReadonlySet<string>,
  maxNodes = 500_000,
): ScanResult {
  const usage: AttributeUsage = new Map();
  let skipped = 0;
  let scanned = 0;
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
    const stack: XNode[] = [tree.document];
    while (stack.length > 0) {
      const n = stack.pop() as XNode;
      for (const a of n.attributes) {
        if (!names.has(a.localName)) continue;
        const values = usage.get(a.localName) ?? new Map<string, number>();
        values.set(a.value, (values.get(a.value) ?? 0) + 1);
        usage.set(a.localName, values);
      }
      for (const c of n.children) if (c.kind === 'element') stack.push(c);
    }
  }
  return { usage, skipped, scanned };
}

export interface ValueRow {
  readonly value: string;
  readonly count: number;
}

export interface VocabularyReport {
  readonly type: EnumerationType;
  /** Enumerated values with their use counts (0 = never used in the scanned documents). */
  readonly values: readonly ValueRow[];
  /** Values used by the type's attributes that the enumeration does not list. */
  readonly notListed: readonly ValueRow[];
}

/**
 * Joins enumerations with scanned usage. Only types that have at least one attribute are
 * meaningful for the join; others report every value as unused.
 */
export function reconcileVocabulary(
  types: readonly EnumerationType[],
  usage: AttributeUsage,
): VocabularyReport[] {
  return types.map((type) => {
    const counts = new Map<string, number>();
    for (const attr of type.attributes) {
      for (const [v, n] of usage.get(attr) ?? []) counts.set(v, (counts.get(v) ?? 0) + n);
    }
    const listed = new Set(type.values);
    return {
      type,
      values: type.values.map((value) => ({ value, count: counts.get(value) ?? 0 })),
      notListed: [...counts]
        .filter(([v]) => !listed.has(v))
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
    };
  });
}
