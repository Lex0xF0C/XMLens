import type { XsdIndex, XsdSimpleInfo } from './xsdIndex';
import type { XsdFacet } from './xsdSchemaDom';

/**
 * The data types of a schema as one picture: every named simple type placed under the built-in
 * type it ultimately restricts (lists and unions grouped apart), with its effective facets, how
 * many declarations use it, an example value for patterns where one can be produced, groups of
 * types with the same base and facets, and the attributes and elements typed by built-ins directly.
 * Pure and DOM-free.
 */

export interface DataTypeNode {
  readonly key: string;
  readonly name: string;
  readonly variety: XsdSimpleInfo['variety'];
  /** Built-in base (atomic), item type (list), or member types (union), as written. */
  readonly base: string;
  readonly facets: readonly XsdFacet[];
  /** Named simple type this one restricts directly, if any. */
  readonly parentKey?: string;
  readonly childKeys: readonly string[];
  /** Declarations that use it as their type, item type, or member type. */
  readonly uses: number;
  readonly documented: boolean;
  readonly inMain: boolean;
  /** Example matching the pattern facet(s), when one could be produced. */
  readonly example?: string;
  /** True when the example was checked against the pattern(s) with a regular expression. */
  readonly exampleChecked: boolean;
}

export interface BuiltinUse {
  readonly builtin: string;
  readonly attributes: readonly string[];
  readonly elements: readonly string[];
}

export interface DataTypeMap {
  readonly nodes: ReadonlyMap<string, DataTypeNode>;
  /** Top-level groups: a built-in name for atomic types, `list` or `union` otherwise. */
  readonly groups: readonly { readonly group: string; readonly keys: readonly string[] }[];
  /** Named simple types with the same variety, base, and facets. */
  readonly duplicates: readonly (readonly string[])[];
  readonly builtinUses: readonly BuiltinUse[];
}

const localName = (qname: string): string =>
  qname.includes(':') ? qname.slice(qname.indexOf(':') + 1) : qname;

/** Built-in XSD 1.0 simple type names (local names). */
const BUILTINS = new Set([
  'string',
  'normalizedString',
  'token',
  'language',
  'Name',
  'NCName',
  'ID',
  'IDREF',
  'IDREFS',
  'ENTITY',
  'ENTITIES',
  'NMTOKEN',
  'NMTOKENS',
  'QName',
  'NOTATION',
  'anyURI',
  'boolean',
  'base64Binary',
  'hexBinary',
  'decimal',
  'integer',
  'nonPositiveInteger',
  'negativeInteger',
  'long',
  'int',
  'short',
  'byte',
  'nonNegativeInteger',
  'unsignedLong',
  'unsignedInt',
  'unsignedShort',
  'unsignedByte',
  'positiveInteger',
  'float',
  'double',
  'duration',
  'dateTime',
  'time',
  'date',
  'gYearMonth',
  'gYear',
  'gMonthDay',
  'gDay',
  'gMonth',
  'anySimpleType',
]);

export function isBuiltinType(qname: string): boolean {
  return BUILTINS.has(localName(qname));
}

// --- Example values for XSD regular expressions (a common subset) ---

interface Gen {
  text: string;
  pos: number;
}

const CLASS_SAMPLES: Readonly<Record<string, string>> = {
  d: '0',
  w: 'a',
  s: ' ',
  i: 'a',
  c: 'a',
  D: 'a',
  W: '-',
  S: 'a',
  I: '0',
  C: ' ',
};

/** Picks a character that matches a character class body such as `a-zA-Z0-9_` or `^0-9`. */
function sampleFromClass(body: string): string | undefined {
  if (body.startsWith('^')) {
    for (const c of ['a', 'Z', '0', '_', 'x']) {
      if (!new RegExp(`[${body}]`, 'u').test(c)) continue;
      return c;
    }
    return undefined;
  }
  if (body.startsWith('\\')) {
    const e = body[1] ?? '';
    return CLASS_SAMPLES[e] ?? (/[-\\.[\]^$(){}|?*+]/.test(e) ? e : undefined);
  }
  if (body.includes('-[')) return undefined; // Class subtraction: not attempted.
  return body[0];
}

/** Generates one string matching `pattern` or returns undefined for unsupported constructs. */
export function exampleForPattern(pattern: string): string | undefined {
  const g: Gen = { text: pattern, pos: 0 };
  const out = alternation(g);
  return out !== undefined && g.pos === pattern.length ? out : undefined;
}

function alternation(g: Gen): string | undefined {
  const first = sequence(g);
  // Take the first branch; skip the others.
  while (g.text[g.pos] === '|') {
    g.pos += 1;
    if (sequence(g) === undefined) return undefined;
  }
  return first;
}

function sequence(g: Gen): string | undefined {
  let out = '';
  while (g.pos < g.text.length && g.text[g.pos] !== '|' && g.text[g.pos] !== ')') {
    const atom = atomOf(g);
    if (atom === undefined) return undefined;
    const times = quantifier(g);
    if (times === undefined) return undefined;
    out += atom.repeat(times);
  }
  return out;
}

function atomOf(g: Gen): string | undefined {
  const c = g.text[g.pos] ?? '';
  if (c === '(') {
    g.pos += 1;
    const inner = alternation(g);
    if (g.text[g.pos] !== ')') return undefined;
    g.pos += 1;
    return inner;
  }
  if (c === '[') {
    let depth = 0;
    let end = g.pos;
    for (; end < g.text.length; end++) {
      const ch = g.text[end];
      if (ch === '\\') {
        end += 1;
        continue;
      }
      if (ch === '[') depth += 1;
      if (ch === ']') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    if (end >= g.text.length) return undefined;
    const body = g.text.slice(g.pos + 1, end);
    g.pos = end + 1;
    return sampleFromClass(body);
  }
  if (c === '\\') {
    const e = g.text[g.pos + 1] ?? '';
    g.pos += 2;
    if (e === 'p' || e === 'P') {
      // \p{L} and friends: a letter matches the common categories.
      const close = g.text.indexOf('}', g.pos);
      if (close < 0) return undefined;
      const cat = g.text.slice(g.pos + 1, close);
      g.pos = close + 1;
      if (e === 'P') return undefined;
      if (cat === 'Lu' || cat === 'Lt') return 'A';
      if (cat.startsWith('L')) return 'a';
      return cat.startsWith('N') ? '0' : undefined;
    }
    if (CLASS_SAMPLES[e] !== undefined) return CLASS_SAMPLES[e];
    if (e === 'n') return '\n';
    if (e === 't') return '\t';
    return e;
  }
  if (c === '.') {
    g.pos += 1;
    return 'a';
  }
  if ('?*+{'.includes(c)) return undefined;
  g.pos += 1;
  return c;
}

function quantifier(g: Gen): number | undefined {
  const c = g.text[g.pos];
  if (c === '?' || c === '*' || c === '+') {
    // One occurrence satisfies all three.
    g.pos += 1;
    return 1;
  }
  if (c === '{') {
    const close = g.text.indexOf('}', g.pos);
    if (close < 0) return undefined;
    const body = g.text.slice(g.pos + 1, close);
    g.pos = close + 1;
    const m = /^(\d+)(,(\d*))?$/.exec(body);
    if (m === null) return undefined;
    const n = Number.parseInt(m[1] ?? '0', 10);
    return Math.min(Math.max(n, 1), 64);
  }
  return 1;
}

/** Checks a value against XSD patterns via JavaScript regular expressions (common subset). */
function matchesPatterns(value: string, patterns: readonly string[]): boolean | undefined {
  try {
    return patterns.every((p) => {
      const js = p.replace(/\\i/g, '[A-Za-z_:]').replace(/\\c/g, '[-A-Za-z0-9._:]');
      return new RegExp(`^(?:${js})$`, 'u').test(value);
    });
  } catch {
    return undefined;
  }
}

const facetSignature = (s: XsdSimpleInfo): string =>
  `${s.variety}|${localName(s.base)}|${[...s.facets]
    .map((f) => `${f.name}=${f.value}`)
    .sort()
    .join(',')}`;

/** Builds the data type map; see the module comment. */
export function buildDataTypeMap(index: XsdIndex): DataTypeMap {
  const simple = index.decls.filter((d) => d.kind === 'simpleType' && d.simple !== undefined);
  const parentOf = new Map<string, string>();
  for (const d of simple) {
    for (const k of d.derived) {
      if (index.byKey.get(k)?.kind === 'simpleType') parentOf.set(k, d.key);
    }
  }
  const nodes = new Map<string, DataTypeNode>();
  for (const d of simple) {
    const s = d.simple as XsdSimpleInfo;
    const patterns = s.facets.filter((f) => f.name === 'pattern').map((f) => f.value);
    let example: string | undefined;
    let exampleChecked = false;
    if (patterns.length > 0) {
      const candidate = exampleForPattern(patterns[0] ?? '');
      if (candidate !== undefined) {
        const ok = matchesPatterns(candidate, patterns);
        if (ok !== false) {
          example = candidate;
          exampleChecked = ok === true;
        }
      }
    }
    const parentKey = parentOf.get(d.key);
    nodes.set(d.key, {
      key: d.key,
      name: d.name,
      variety: s.variety,
      base: s.base,
      facets: s.facets,
      ...(parentKey !== undefined ? { parentKey } : {}),
      childKeys: d.derived.filter((k) => index.byKey.get(k)?.kind === 'simpleType'),
      uses: d.usedBy.filter((u) => u.role !== 'base').length,
      documented: d.documentation !== undefined,
      inMain: d.inMain,
      ...(example !== undefined ? { example } : {}),
      exampleChecked,
    });
  }
  const groupMap = new Map<string, string[]>();
  for (const n of nodes.values()) {
    if (n.parentKey !== undefined) continue;
    const group = n.variety === 'atomic' ? localName(n.base) || 'anySimpleType' : n.variety;
    const list = groupMap.get(group) ?? [];
    list.push(n.key);
    groupMap.set(group, list);
  }
  const groups = [...groupMap.entries()]
    .map(([group, keys]) => ({
      group,
      keys: keys.sort((a, b) => (nodes.get(a)?.name ?? a).localeCompare(nodes.get(b)?.name ?? b)),
    }))
    .sort((a, b) => b.keys.length - a.keys.length || a.group.localeCompare(b.group));

  const bySig = new Map<string, string[]>();
  for (const d of simple) {
    const s = d.simple as XsdSimpleInfo;
    if (s.facets.length === 0 && s.variety === 'atomic') continue;
    const sig = facetSignature(s);
    const list = bySig.get(sig) ?? [];
    list.push(d.key);
    bySig.set(sig, list);
  }
  const duplicates = [...bySig.values()].filter((l) => l.length > 1).map((l) => l.sort());

  const builtin = new Map<string, { attributes: Set<string>; elements: Set<string> }>();
  const note = (label: string, kind: 'attributes' | 'elements', name: string): void => {
    if (!isBuiltinType(label)) return;
    const b = localName(label);
    const entry = builtin.get(b) ?? { attributes: new Set<string>(), elements: new Set<string>() };
    entry[kind].add(name);
    builtin.set(b, entry);
  };
  for (const a of index.attributeNames.values()) {
    for (const l of a.typeLabels) note(l, 'attributes', a.name);
  }
  for (const e of index.elementNames.values()) {
    for (const l of e.typeLabels) note(l, 'elements', e.name);
  }
  const builtinUses = [...builtin.entries()]
    .map(([b, v]) => ({
      builtin: b,
      attributes: [...v.attributes].sort((x, y) => x.localeCompare(y)),
      elements: [...v.elements].sort((x, y) => x.localeCompare(y)),
    }))
    .sort(
      (a, b) =>
        b.attributes.length + b.elements.length - (a.attributes.length + a.elements.length) ||
        a.builtin.localeCompare(b.builtin),
    );
  return { nodes, groups, duplicates, builtinUses };
}
