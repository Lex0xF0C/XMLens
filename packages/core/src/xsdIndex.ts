import { checkWellFormedness } from './wellFormedness';
import { buildXmlTree, type XNode } from './xpath/xmlTree';
import {
  FACET_NAMES,
  XSD_NS,
  attr,
  fullDocumentationOf,
  resolveQName,
  xsChildren,
  type XsdFacet,
} from './xsdSchemaDom';

/**
 * A declaration-centred index of an XSD 1.0 document (and optional include/import closure): every
 * global element, type, group, attribute group, and attribute with its documentation, content model,
 * effective attributes and children, inheritance, and "used by" back references. It is the data
 * behind the reference-style schema views. Names are matched by local name (namespaces are not
 * distinguished), like the structure diagram. Pure and DOM-free; nothing is fetched.
 */

export type XsdDeclKind =
  'element' | 'complexType' | 'simpleType' | 'group' | 'attributeGroup' | 'attribute';

export type XsdUsageRole =
  | 'type'
  | 'ref'
  | 'base'
  | 'group'
  | 'attributeGroup'
  | 'substitutionGroup'
  | 'attributeType'
  | 'memberType'
  | 'itemType';

export interface XsdUsageRef {
  /** Key of the global declaration that contains the reference. */
  readonly fromKey: string;
  readonly role: XsdUsageRole;
  /** Local element or attribute name inside `fromKey` that carries the reference, if any. */
  readonly via?: string;
}

export type XsdModelNode =
  | {
      readonly kind: 'sequence' | 'choice' | 'all';
      readonly min: string;
      readonly max: string;
      readonly items: readonly XsdModelNode[];
    }
  | {
      readonly kind: 'element';
      readonly name: string;
      /** True for `ref=` particles (the declaration is the global element `declKey`). */
      readonly ref: boolean;
      readonly declKey?: string;
      readonly typeLabel?: string;
      readonly typeKey?: string;
      /** Anonymous type of a local element. */
      readonly content?: XsdContent;
      readonly min: string;
      readonly max: string;
      readonly line?: number;
      readonly documentation?: string;
    }
  | {
      readonly kind: 'group';
      readonly name: string;
      readonly key?: string;
      readonly min: string;
      readonly max: string;
    }
  | {
      readonly kind: 'any';
      readonly namespace: string;
      /** `strict`, `lax`, or `skip` (the default `strict` when not written). */
      readonly processContents: string;
      readonly min: string;
      readonly max: string;
    };

/** An attribute as declared (before groups and inheritance are expanded). */
export type XsdAttributeDecl =
  | {
      readonly kind: 'attribute';
      readonly name: string;
      readonly typeLabel?: string;
      readonly typeKey?: string;
      readonly required: boolean;
      readonly prohibited: boolean;
      readonly defaultValue?: string;
      readonly fixedValue?: string;
      readonly baseType?: string;
      readonly facets?: readonly XsdFacet[];
      readonly documentation?: string;
      readonly line?: number;
    }
  | { readonly kind: 'attributeGroup'; readonly name: string; readonly key?: string }
  | { readonly kind: 'wildcard'; readonly namespace: string; readonly processContents: string };

export interface XsdContent {
  readonly model?: XsdModelNode;
  readonly attributes: readonly XsdAttributeDecl[];
  readonly base?: {
    readonly label: string;
    readonly key?: string;
    readonly derivation: 'extension' | 'restriction';
    /** `simpleContent` derivation (the base is a simple type or a type with simple content). */
    readonly simple: boolean;
  };
  readonly mixed: boolean;
  /** Effective attributes and children after groups and inheritance (filled for every content). */
  readonly effective?: {
    readonly attributes: readonly XsdAttributeUse[];
    readonly children: readonly XsdChildRef[];
  };
}

/** An `xs:any` or `xs:anyAttribute` as written. */
export interface XsdWildcard {
  readonly namespace: string;
  readonly processContents: string;
}

export interface XsdAttributeUse {
  readonly name: string;
  readonly wildcard: boolean;
  /** For a wildcard (`@*`): its `processContents`. */
  readonly processContents?: string;
  readonly typeLabel?: string;
  readonly typeKey?: string;
  readonly required: boolean;
  readonly defaultValue?: string;
  readonly fixedValue?: string;
  readonly baseType?: string;
  readonly facets?: readonly XsdFacet[];
  readonly documentation?: string;
  readonly origin:
    | { readonly kind: 'own' }
    | { readonly kind: 'base'; readonly from: string }
    | { readonly kind: 'group'; readonly from: string };
}

export interface XsdChildRef {
  readonly name: string;
  readonly min: string;
  readonly max: string;
  readonly typeLabel?: string;
  /** Key of the global element when the child is one (or refers to one). */
  readonly declKey?: string;
}

export interface XsdSimpleInfo {
  readonly variety: 'atomic' | 'list' | 'union';
  /** Built-in base type (atomic), item type (list) or member types (union), as written. */
  readonly base: string;
  readonly facets: readonly XsdFacet[];
}

export interface XsdDecl {
  /** `kind:name`, unique in the index. */
  readonly key: string;
  readonly kind: XsdDeclKind;
  readonly name: string;
  readonly documentation?: string;
  readonly line?: number;
  readonly offset?: number;
  readonly inMain: boolean;
  readonly abstract: boolean;
  readonly typeLabel?: string;
  readonly typeKey?: string;
  readonly substitutionGroup?: string;
  readonly nillable: boolean;
  readonly defaultValue?: string;
  readonly fixedValue?: string;
  /** Own content (complex types, and elements with an anonymous type). */
  readonly content?: XsdContent;
  /** Own content model rendered as an expression such as `(a, (b | c)*, d?)`. */
  readonly modelText?: string;
  readonly simple?: XsdSimpleInfo;
  /** Effective attributes (own, from attribute groups, and inherited). */
  readonly attributes: readonly XsdAttributeUse[];
  /** Effective child elements, by name. */
  readonly children: readonly XsdChildRef[];
  readonly hasWildcardChild: boolean;
  /** Effective `xs:any` particles (own, grouped, and inherited by extension). */
  readonly wildcardChildren: readonly XsdWildcard[];
  readonly usedBy: readonly XsdUsageRef[];
  /** Keys of types derived from this one, or of elements substitutable for this element. */
  readonly derived: readonly string[];
}

export interface XsdElementUse {
  readonly ownerKey: string;
  readonly global: boolean;
  readonly typeLabel?: string;
  readonly line?: number;
  readonly documentation?: string;
}

/** All declarations of one element name (global and local), merged. */
export interface XsdElementName {
  readonly name: string;
  readonly uses: readonly XsdElementUse[];
  /** Distinct type labels; more than one means the same name is typed differently in places. */
  readonly typeLabels: readonly string[];
  readonly children: readonly string[];
  readonly parents: readonly string[];
  readonly attributes: readonly string[];
  readonly documented: boolean;
}

export interface XsdAttributeName {
  readonly name: string;
  readonly typeLabels: readonly string[];
  readonly elements: readonly string[];
}

export interface XsdIndex {
  readonly targetNamespace: string;
  readonly elementFormQualified: boolean;
  readonly decls: readonly XsdDecl[];
  readonly byKey: ReadonlyMap<string, XsdDecl>;
  readonly elementNames: ReadonlyMap<string, XsdElementName>;
  readonly attributeNames: ReadonlyMap<string, XsdAttributeName>;
}

export interface XsdIndexOptions {
  readonly additionalSchemas?: readonly string[];
  readonly maxNodes?: number;
  readonly maxDecls?: number;
}

export type XsdIndexResult =
  | { readonly ok: true; readonly index: XsdIndex }
  | {
      readonly ok: false;
      readonly reason: 'empty' | 'not-well-formed' | 'not-schema' | 'no-elements' | 'limit';
    };

type Writable<T> = { -readonly [K in keyof T]: T[K] };

const DECL_KINDS: readonly XsdDeclKind[] = [
  'element',
  'complexType',
  'simpleType',
  'group',
  'attributeGroup',
  'attribute',
];

export const declKey = (kind: XsdDeclKind, name: string): string => `${kind}:${name}`;

function occurs(el: XNode): { min: string; max: string } {
  return { min: attr(el, 'minOccurs') ?? '1', max: attr(el, 'maxOccurs') ?? '1' };
}

function mulMin(a: string, b: string): string {
  return String(Number.parseInt(a, 10) * Number.parseInt(b, 10) || 0);
}

function mulMax(a: string, b: string): string {
  if (a === '0' || b === '0') return '0';
  if (a === 'unbounded' || b === 'unbounded') return 'unbounded';
  return String(Number.parseInt(a, 10) * Number.parseInt(b, 10));
}

/** `?`, `*`, `+`, `{2,5}` suffix of a particle's occurrence range (empty for exactly one). */
export function occurrenceSuffix(min: string, max: string): string {
  if (min === '1' && max === '1') return '';
  if (min === '0' && max === '1') return '?';
  if (min === '0' && max === 'unbounded') return '*';
  if (min === '1' && max === 'unbounded') return '+';
  return `{${min},${max === 'unbounded' ? '*' : max}}`;
}

/** Renders a content model as `(a, (b | c)*, ‹Group›)`; `‹x›` marks a group reference. */
export function renderXsdModel(node: XsdModelNode): string {
  const suffix = occurrenceSuffix(node.min, node.max);
  switch (node.kind) {
    case 'element':
      return `${node.name}${suffix}`;
    case 'group':
      return `‹${node.name}›${suffix}`;
    case 'any':
      return `any${suffix}`;
    default: {
      const sep = node.kind === 'sequence' ? ', ' : node.kind === 'choice' ? ' | ' : ' & ';
      const inner = node.items.map(renderXsdModel).join(sep);
      const wrapped = node.kind === 'all' ? `all(${inner})` : `(${inner})`;
      return node.items.length === 1 && suffix === '' && node.kind !== 'all'
        ? inner
        : `${wrapped}${suffix}`;
    }
  }
}

/** Splits `purchaseOrderLine_ID` into lowercase words: `purchase`, `order`, `line`, `id`. */
export function splitNameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase());
}

/** Groups names by the words they are made of (words used by at least `minCount` names). */
export function groupNamesByWord(
  names: readonly string[],
  minCount = 2,
): { word: string; names: string[] }[] {
  const map = new Map<string, Set<string>>();
  for (const n of names) {
    for (const w of new Set(splitNameWords(n))) {
      const set = map.get(w) ?? new Set<string>();
      set.add(n);
      map.set(w, set);
    }
  }
  return [...map.entries()]
    .filter(([, set]) => set.size >= minCount)
    .map(([word, set]) => ({ word, names: [...set].sort() }))
    .sort((a, b) => b.names.length - a.names.length || a.word.localeCompare(b.word));
}

/** Builds the index; see the module comment. */
export function buildXsdIndex(xsdText: string, options: XsdIndexOptions = {}): XsdIndexResult {
  if (xsdText.trim() === '') return { ok: false, reason: 'empty' };
  if (!checkWellFormedness(xsdText).wellFormed) return { ok: false, reason: 'not-well-formed' };
  const maxNodes = options.maxNodes ?? 500_000;
  const tree = buildXmlTree(xsdText, maxNodes);
  if (tree.truncated) return { ok: false, reason: 'limit' };
  const schema = tree.document.children.find((c) => c.kind === 'element');
  if (!schema || schema.namespaceURI !== XSD_NS || schema.localName !== 'schema') {
    return { ok: false, reason: 'not-schema' };
  }
  const schemas: XNode[] = [schema];
  for (const extra of options.additionalSchemas ?? []) {
    if (!checkWellFormedness(extra).wellFormed) continue;
    const t = buildXmlTree(extra, maxNodes);
    const r = t.document.children.find((c) => c.kind === 'element');
    if (!t.truncated && r !== undefined && r.namespaceURI === XSD_NS && r.localName === 'schema') {
      schemas.push(r);
    }
  }
  const lineStarts: number[] = [0];
  for (let i = xsdText.indexOf('\n'); i >= 0; i = xsdText.indexOf('\n', i + 1)) {
    lineStarts.push(i + 1);
  }
  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const isMain = (el: XNode): boolean => {
    let top: XNode = el;
    while (top.parent !== null && top.parent.kind !== 'document') top = top.parent;
    return top === schema;
  };
  const where = (el: XNode): { line?: number; offset?: number } =>
    isMain(el) ? { line: lineOf(el.startOffset), offset: el.startOffset } : {};

  // ---- global declarations -------------------------------------------------------------------
  const nodes = new Map<string, XNode>();
  const order: string[] = [];
  const maxDecls = options.maxDecls ?? 50_000;
  for (const s of schemas) {
    for (const kind of DECL_KINDS) {
      for (const c of xsChildren(s, kind)) {
        const name = attr(c, 'name');
        const key = name === undefined ? undefined : declKey(kind, name);
        if (key !== undefined && !nodes.has(key) && order.length < maxDecls) {
          nodes.set(key, c);
          order.push(key);
        }
      }
    }
  }
  if (![...nodes.keys()].some((k) => k.startsWith('element:'))) {
    return { ok: false, reason: 'no-elements' };
  }

  const resolveKey = (
    el: XNode,
    raw: string,
    kinds: readonly XsdDeclKind[],
  ): { label: string; key?: string; builtin: boolean } => {
    const q = resolveQName(el, raw);
    for (const kind of kinds) {
      const key = declKey(kind, q.local);
      if (q.ns !== XSD_NS && nodes.has(key)) return { label: raw, key, builtin: false };
    }
    return { label: raw, builtin: q.ns === XSD_NS };
  };

  const usage = new Map<string, XsdUsageRef[]>();
  const addUsage = (targetKey: string | undefined, ref: XsdUsageRef): void => {
    if (targetKey === undefined) return;
    const list = usage.get(targetKey) ?? [];
    list.push(ref);
    usage.set(targetKey, list);
  };

  // ---- simple types --------------------------------------------------------------------------
  const simpleInfo = (st: XNode, guard: readonly string[], ownerKey: string): XsdSimpleInfo => {
    const list = xsChildren(st, 'list')[0];
    if (list !== undefined) {
      const item = attr(list, 'itemType');
      if (item !== undefined)
        addUsage(resolveKey(list, item, ['simpleType']).key, {
          fromKey: ownerKey,
          role: 'itemType',
        });
      return { variety: 'list', base: item ?? 'anonymous', facets: [] };
    }
    const union = xsChildren(st, 'union')[0];
    if (union !== undefined) {
      const members = (attr(union, 'memberTypes') ?? '').split(/\s+/).filter((m) => m !== '');
      for (const m of members) {
        addUsage(resolveKey(union, m, ['simpleType']).key, {
          fromKey: ownerKey,
          role: 'memberType',
        });
      }
      return { variety: 'union', base: members.join(' ') || 'anonymous', facets: [] };
    }
    const restriction = xsChildren(st, 'restriction')[0];
    if (restriction === undefined) return { variety: 'atomic', base: '', facets: [] };
    const own: XsdFacet[] = xsChildren(restriction, ...FACET_NAMES).map((f) => ({
      name: f.localName,
      value: attr(f, 'value') ?? '',
    }));
    const baseRaw = attr(restriction, 'base');
    let inner: XsdSimpleInfo = { variety: 'atomic', base: '', facets: [] };
    if (baseRaw !== undefined) {
      const b = resolveKey(restriction, baseRaw, ['simpleType']);
      inner = { variety: 'atomic', base: baseRaw, facets: [] };
      if (b.key !== undefined) {
        const named = nodes.get(b.key);
        addUsage(b.key, { fromKey: ownerKey, role: 'base' });
        if (named !== undefined && !guard.includes(b.key) && guard.length < 8) {
          inner = simpleInfo(named, [...guard, b.key], ownerKey);
        }
      }
    } else {
      const anonymous = xsChildren(restriction, 'simpleType')[0];
      if (anonymous !== undefined) inner = simpleInfo(anonymous, guard, ownerKey);
    }
    const ownNames = new Set(own.map((f) => f.name));
    const inherited = inner.facets.filter((f) => f.name === 'pattern' || !ownNames.has(f.name));
    return { variety: inner.variety, base: inner.base, facets: [...own, ...inherited] };
  };

  // ---- element uses and content --------------------------------------------------------------
  interface Use {
    readonly name: string;
    readonly ownerKey: string;
    readonly global: boolean;
    readonly typeLabel?: string;
    readonly typeKey?: string;
    readonly content?: XsdContent;
    readonly line?: number;
    readonly documentation?: string;
  }
  const uses: Use[] = [];

  const readAttrs = (holder: XNode, ownerKey: string): XsdAttributeDecl[] => {
    const out: XsdAttributeDecl[] = [];
    for (const n of holder.children) {
      if (n.kind !== 'element' || n.namespaceURI !== XSD_NS) continue;
      if (n.localName === 'attribute') {
        const ref = attr(n, 'ref');
        const name = attr(n, 'name') ?? (ref === undefined ? '?' : resolveQName(n, ref).local);
        const globalDecl = ref === undefined ? undefined : nodes.get(declKey('attribute', name));
        const src = globalDecl ?? n;
        const typeRaw = attr(src, 'type');
        const t = typeRaw === undefined ? undefined : resolveKey(src, typeRaw, ['simpleType']);
        const inline = xsChildren(src, 'simpleType')[0];
        const named = t?.key === undefined ? undefined : nodes.get(t.key);
        const info =
          inline !== undefined
            ? simpleInfo(inline, [], ownerKey)
            : named !== undefined && t?.key !== undefined
              ? simpleInfo(named, [t.key], ownerKey)
              : undefined;
        if (t?.key !== undefined) {
          addUsage(t.key, { fromKey: ownerKey, role: 'attributeType', via: name });
        }
        if (ref !== undefined) {
          addUsage(globalDecl === undefined ? undefined : declKey('attribute', name), {
            fromKey: ownerKey,
            role: 'ref',
            via: name,
          });
        }
        const doc = fullDocumentationOf(src);
        const def = attr(src, 'default');
        const fixed = attr(src, 'fixed');
        out.push({
          kind: 'attribute',
          name,
          required: attr(n, 'use') === 'required',
          prohibited: attr(n, 'use') === 'prohibited',
          ...(typeRaw !== undefined
            ? { typeLabel: typeRaw }
            : inline !== undefined
              ? { typeLabel: 'simpleType' }
              : {}),
          ...(t?.key !== undefined ? { typeKey: t.key } : {}),
          ...(def !== undefined ? { defaultValue: def } : {}),
          ...(fixed !== undefined ? { fixedValue: fixed } : {}),
          ...(info !== undefined && info.base !== '' ? { baseType: info.base } : {}),
          ...(info !== undefined && info.facets.length > 0 ? { facets: info.facets } : {}),
          ...(doc !== undefined ? { documentation: doc } : {}),
          ...(isMain(n) ? { line: lineOf(n.startOffset) } : {}),
        });
      } else if (n.localName === 'attributeGroup') {
        const ref = attr(n, 'ref');
        if (ref === undefined) continue;
        const r = resolveKey(n, ref, ['attributeGroup']);
        addUsage(r.key, { fromKey: ownerKey, role: 'attributeGroup' });
        out.push({
          kind: 'attributeGroup',
          name: resolveQName(n, ref).local,
          ...(r.key !== undefined ? { key: r.key } : {}),
        });
      } else if (n.localName === 'anyAttribute') {
        out.push({
          kind: 'wildcard',
          namespace: attr(n, 'namespace') ?? '##any',
          processContents: attr(n, 'processContents') ?? 'strict',
        });
      }
    }
    return out;
  };

  const readParticle = (n: XNode, ownerKey: string): XsdModelNode | undefined => {
    switch (n.localName) {
      case 'sequence':
      case 'choice':
      case 'all': {
        const items = n.children
          .filter((c) => c.kind === 'element' && c.namespaceURI === XSD_NS)
          .map((c) => readParticle(c, ownerKey))
          .filter((x): x is XsdModelNode => x !== undefined);
        return { kind: n.localName, ...occurs(n), items };
      }
      case 'element':
        return readElementParticle(n, ownerKey);
      case 'any':
        return {
          kind: 'any',
          namespace: attr(n, 'namespace') ?? '##any',
          processContents: attr(n, 'processContents') ?? 'strict',
          ...occurs(n),
        };
      case 'group': {
        const ref = attr(n, 'ref');
        if (ref === undefined) return undefined;
        const r = resolveKey(n, ref, ['group']);
        addUsage(r.key, { fromKey: ownerKey, role: 'group' });
        return {
          kind: 'group',
          name: resolveQName(n, ref).local,
          ...(r.key !== undefined ? { key: r.key } : {}),
          ...occurs(n),
        };
      }
      default:
        return undefined;
    }
  };

  const readContent = (ct: XNode, ownerKey: string): XsdContent => {
    const complexContent = xsChildren(ct, 'complexContent')[0];
    const simpleContent = xsChildren(ct, 'simpleContent')[0];
    const wrapper = complexContent ?? simpleContent;
    const derivation =
      wrapper === undefined ? undefined : xsChildren(wrapper, 'extension', 'restriction')[0];
    const holder = derivation ?? ct;
    let base: Writable<NonNullable<XsdContent['base']>> | undefined;
    if (derivation !== undefined) {
      const baseRaw = attr(derivation, 'base');
      if (baseRaw !== undefined) {
        const r = resolveKey(derivation, baseRaw, ['complexType', 'simpleType']);
        base = {
          label: baseRaw,
          derivation: derivation.localName === 'extension' ? 'extension' : 'restriction',
          simple: simpleContent !== undefined,
          ...(r.key !== undefined ? { key: r.key } : {}),
        };
        addUsage(r.key, { fromKey: ownerKey, role: 'base' });
      }
    }
    const particleEl = holder.children.find(
      (c) =>
        c.kind === 'element' &&
        c.namespaceURI === XSD_NS &&
        ['sequence', 'choice', 'all', 'group'].includes(c.localName),
    );
    const model = particleEl === undefined ? undefined : readParticle(particleEl, ownerKey);
    return {
      attributes: readAttrs(holder, ownerKey),
      mixed:
        attr(ct, 'mixed') === 'true' ||
        (complexContent !== undefined && attr(complexContent, 'mixed') === 'true'),
      ...(model !== undefined ? { model } : {}),
      ...(base !== undefined ? { base } : {}),
    };
  };

  const registerElement = (
    el: XNode,
    ownerKey: string,
    global: boolean,
  ): { use: Use; label?: string; typeKey?: string } => {
    const name = attr(el, 'name') ?? '?';
    const typeRaw = attr(el, 'type');
    const t =
      typeRaw === undefined ? undefined : resolveKey(el, typeRaw, ['complexType', 'simpleType']);
    if (t?.key !== undefined) addUsage(t.key, { fromKey: ownerKey, role: 'type', via: name });
    const inline = xsChildren(el, 'complexType')[0];
    const content = inline === undefined ? undefined : readContent(inline, ownerKey);
    const doc = fullDocumentationOf(el);
    const use: Use = {
      name,
      ownerKey,
      global,
      ...(typeRaw !== undefined
        ? { typeLabel: typeRaw }
        : inline !== undefined
          ? { typeLabel: '(anonymous)' }
          : xsChildren(el, 'simpleType')[0] !== undefined
            ? { typeLabel: 'simpleType' }
            : { typeLabel: 'anyType' }),
      ...(t?.key !== undefined ? { typeKey: t.key } : {}),
      ...(content !== undefined ? { content } : {}),
      ...(isMain(el) ? { line: lineOf(el.startOffset) } : {}),
      ...(doc !== undefined ? { documentation: doc } : {}),
    };
    uses.push(use);
    return { use };
  };

  const readElementParticle = (n: XNode, ownerKey: string): XsdModelNode => {
    const ref = attr(n, 'ref');
    if (ref !== undefined) {
      const local = resolveQName(n, ref).local;
      const key = declKey('element', local);
      const known = nodes.has(key);
      addUsage(known ? key : undefined, { fromKey: ownerKey, role: 'ref' });
      return {
        kind: 'element',
        name: local,
        ref: true,
        ...(known ? { declKey: key } : {}),
        ...occurs(n),
      };
    }
    const { use } = registerElement(n, ownerKey, false);
    return {
      kind: 'element',
      name: use.name,
      ref: false,
      ...(use.typeLabel !== undefined ? { typeLabel: use.typeLabel } : {}),
      ...(use.typeKey !== undefined ? { typeKey: use.typeKey } : {}),
      ...(use.content !== undefined ? { content: use.content } : {}),
      ...(use.line !== undefined ? { line: use.line } : {}),
      ...(use.documentation !== undefined ? { documentation: use.documentation } : {}),
      ...occurs(n),
    };
  };

  // ---- first pass: read every global declaration ---------------------------------------------
  const drafts = new Map<string, Writable<XsdDecl>>();
  const globalContent = new Map<string, XsdContent | undefined>();
  for (const key of order) {
    const el = nodes.get(key);
    if (el === undefined) continue;
    const kind = key.slice(0, key.indexOf(':')) as XsdDeclKind;
    const name = key.slice(key.indexOf(':') + 1);
    const doc = fullDocumentationOf(el);
    const draft: Writable<XsdDecl> = {
      key,
      kind,
      name,
      inMain: isMain(el),
      abstract: attr(el, 'abstract') === 'true',
      nillable: attr(el, 'nillable') === 'true',
      attributes: [],
      children: [],
      hasWildcardChild: false,
      wildcardChildren: [],
      usedBy: [],
      derived: [],
      ...where(el),
      ...(doc !== undefined ? { documentation: doc } : {}),
    };
    const def = attr(el, 'default');
    const fixed = attr(el, 'fixed');
    if (def !== undefined) draft.defaultValue = def;
    if (fixed !== undefined) draft.fixedValue = fixed;
    if (kind === 'element') {
      const { use } = registerElement(el, key, true);
      if (use.typeLabel !== undefined) draft.typeLabel = use.typeLabel;
      if (use.typeKey !== undefined) draft.typeKey = use.typeKey;
      if (use.content !== undefined) draft.content = use.content;
      const sg = attr(el, 'substitutionGroup');
      if (sg !== undefined) {
        draft.substitutionGroup = sg;
        const r = resolveKey(el, sg, ['element']);
        addUsage(r.key, { fromKey: key, role: 'substitutionGroup' });
        const head = r.key === undefined ? undefined : drafts.get(r.key);
        if (head !== undefined) head.derived = [...head.derived, key];
      }
      const inlineSimple = xsChildren(el, 'simpleType')[0];
      if (inlineSimple !== undefined) draft.simple = simpleInfo(inlineSimple, [], key);
      else if (use.typeKey?.startsWith('simpleType:') === true) {
        const st = nodes.get(use.typeKey);
        if (st !== undefined) draft.simple = simpleInfo(st, [use.typeKey], key);
      }
    } else if (kind === 'complexType') {
      draft.content = readContent(el, key);
    } else if (kind === 'simpleType') {
      draft.simple = simpleInfo(el, [key], key);
    } else if (kind === 'group') {
      const particleEl = el.children.find(
        (c) =>
          c.kind === 'element' &&
          c.namespaceURI === XSD_NS &&
          ['sequence', 'choice', 'all'].includes(c.localName),
      );
      const model = particleEl === undefined ? undefined : readParticle(particleEl, key);
      draft.content = { attributes: [], mixed: false, ...(model !== undefined ? { model } : {}) };
    } else if (kind === 'attributeGroup') {
      draft.content = { attributes: readAttrs(el, key), mixed: false };
    } else {
      const typeRaw = attr(el, 'type');
      if (typeRaw !== undefined) {
        draft.typeLabel = typeRaw;
        const t = resolveKey(el, typeRaw, ['simpleType']);
        if (t.key !== undefined) {
          draft.typeKey = t.key;
          addUsage(t.key, { fromKey: key, role: 'attributeType' });
        }
      }
    }
    globalContent.set(key, draft.content);
    drafts.set(key, draft);
  }
  // Substitution heads declared after their members.
  for (const d of drafts.values()) {
    if (d.kind === 'element' && d.substitutionGroup !== undefined) {
      const head = drafts.get(
        declKey('element', resolveQName(nodes.get(d.key) as XNode, d.substitutionGroup).local),
      );
      if (head !== undefined && !head.derived.includes(d.key))
        head.derived = [...head.derived, d.key];
    }
    if (d.kind === 'complexType' && d.content?.base?.key !== undefined) {
      const parent = drafts.get(d.content.base.key);
      if (parent !== undefined) parent.derived = [...parent.derived, d.key];
    }
  }
  for (const d of drafts.values()) {
    if (d.kind === 'simpleType') {
      const st = nodes.get(d.key);
      const r = st === undefined ? undefined : xsChildren(st, 'restriction')[0];
      const b = r === undefined ? undefined : attr(r, 'base');
      const key =
        r === undefined || b === undefined ? undefined : resolveKey(r, b, ['simpleType']).key;
      const parent = key === undefined ? undefined : drafts.get(key);
      if (parent !== undefined) parent.derived = [...parent.derived, d.key];
    }
  }

  // ---- effective content ---------------------------------------------------------------------
  interface Eff {
    readonly elements: XsdChildRef[];
    readonly attributes: XsdAttributeUse[];
    wildcard: boolean;
    readonly wildcards: XsdWildcard[];
  }
  const effCache = new Map<string, Eff>();

  const leaves = (
    model: XsdModelNode | undefined,
    min: string,
    max: string,
    inChoice: boolean,
    stack: readonly string[],
    out: Eff,
  ): void => {
    if (model === undefined) return;
    const m = inChoice ? '0' : model.min;
    const nmin = mulMin(min, m);
    const nmax = mulMax(max, model.max);
    switch (model.kind) {
      case 'element': {
        if (!out.elements.some((e) => e.name === model.name)) {
          const key = model.declKey ?? (model.ref ? undefined : undefined);
          out.elements.push({
            name: model.name,
            min: nmin,
            max: nmax,
            ...(model.typeLabel !== undefined ? { typeLabel: model.typeLabel } : {}),
            ...(key !== undefined ? { declKey: key } : {}),
          });
        }
        return;
      }
      case 'any':
        out.wildcard = true;
        if (
          !out.wildcards.some(
            (w) => w.namespace === model.namespace && w.processContents === model.processContents,
          )
        ) {
          out.wildcards.push({
            namespace: model.namespace,
            processContents: model.processContents,
          });
        }
        return;
      case 'group': {
        if (model.key === undefined || stack.includes(model.key)) return;
        leaves(globalContent.get(model.key)?.model, nmin, nmax, false, [...stack, model.key], out);
        return;
      }
      default:
        for (const item of model.items) {
          leaves(item, nmin, nmax, model.kind === 'choice' && model.items.length > 1, stack, out);
        }
    }
  };

  const attrUses = (
    decls: readonly XsdAttributeDecl[],
    origin: XsdAttributeUse['origin'],
    stack: readonly string[],
    out: XsdAttributeUse[],
  ): void => {
    for (const a of decls) {
      if (a.kind === 'attribute') {
        if (a.prohibited || out.some((x) => x.name === a.name)) continue;
        out.push({
          name: a.name,
          wildcard: false,
          required: a.required,
          origin,
          ...(a.typeLabel !== undefined ? { typeLabel: a.typeLabel } : {}),
          ...(a.typeKey !== undefined ? { typeKey: a.typeKey } : {}),
          ...(a.defaultValue !== undefined ? { defaultValue: a.defaultValue } : {}),
          ...(a.fixedValue !== undefined ? { fixedValue: a.fixedValue } : {}),
          ...(a.baseType !== undefined ? { baseType: a.baseType } : {}),
          ...(a.facets !== undefined ? { facets: a.facets } : {}),
          ...(a.documentation !== undefined ? { documentation: a.documentation } : {}),
        });
      } else if (a.kind === 'wildcard') {
        if (!out.some((x) => x.wildcard)) {
          out.push({
            name: '@*',
            wildcard: true,
            required: false,
            typeLabel: a.namespace,
            processContents: a.processContents,
            origin,
          });
        }
      } else if (a.key !== undefined && !stack.includes(a.key)) {
        const content = globalContent.get(a.key);
        attrUses(content?.attributes ?? [], { kind: 'group', from: a.key }, [...stack, a.key], out);
      }
    }
  };

  const effOfContent = (content: XsdContent | undefined, stack: readonly string[]): Eff => {
    const out: Eff = { elements: [], attributes: [], wildcard: false, wildcards: [] };
    if (content === undefined) return out;
    const base = content.base;
    const inherited =
      base?.key !== undefined && base.key.startsWith('complexType:') && !stack.includes(base.key)
        ? effOfType(base.key, stack)
        : undefined;
    if (inherited !== undefined && base?.derivation === 'extension') {
      out.elements.push(...inherited.elements);
      if (inherited.wildcard) out.wildcard = true;
      out.wildcards.push(...inherited.wildcards);
    }
    leaves(content.model, '1', '1', false, stack, out);
    attrUses(content.attributes, { kind: 'own' }, stack, out.attributes);
    if (inherited !== undefined) {
      for (const a of inherited.attributes) {
        if (!out.attributes.some((x) => x.name === a.name)) {
          out.attributes.push({
            ...a,
            origin: a.origin.kind === 'own' ? { kind: 'base', from: base?.key ?? '' } : a.origin,
          });
        }
      }
    }
    return out;
  };

  function effOfType(key: string, stack: readonly string[]): Eff {
    const cached = effCache.get(key);
    if (cached !== undefined) return cached;
    if (stack.includes(key))
      return { elements: [], attributes: [], wildcard: false, wildcards: [] };
    const eff = effOfContent(globalContent.get(key), [...stack, key]);
    effCache.set(key, eff);
    return eff;
  }

  const effOfUse = (u: Use): Eff =>
    u.content !== undefined
      ? effOfContent(u.content, [u.ownerKey])
      : u.typeKey?.startsWith('complexType:') === true
        ? effOfType(u.typeKey, [])
        : { elements: [], attributes: [], wildcard: false, wildcards: [] };

  // ---- finalize declarations -----------------------------------------------------------------
  for (const u of uses) {
    if (u.content !== undefined) {
      const eff = effOfContent(u.content, [u.ownerKey]);
      (u.content as Writable<XsdContent>).effective = {
        attributes: eff.attributes,
        children: eff.elements,
      };
    }
  }
  for (const d of drafts.values()) {
    const eff =
      d.kind === 'element'
        ? effOfUse(uses.find((u) => u.global && u.ownerKey === d.key && u.name === d.name) as Use)
        : d.kind === 'complexType'
          ? effOfType(d.key, [])
          : d.kind === 'group' || d.kind === 'attributeGroup'
            ? effOfContent(d.content, [d.key])
            : undefined;
    if (eff !== undefined) {
      d.attributes = eff.attributes;
      d.children = eff.elements;
      d.hasWildcardChild = eff.wildcard;
      d.wildcardChildren = eff.wildcards;
    }
    if (d.content?.model !== undefined) d.modelText = renderXsdModel(d.content.model);
    d.usedBy = usage.get(d.key) ?? [];
  }

  // ---- element-name and attribute-name indexes -----------------------------------------------
  const elementAcc = new Map<
    string,
    {
      uses: XsdElementUse[];
      types: Set<string>;
      children: Set<string>;
      attrs: Set<string>;
      documented: boolean;
    }
  >();
  const attrAcc = new Map<string, { types: Set<string>; elements: Set<string> }>();
  for (const u of uses) {
    const acc = elementAcc.get(u.name) ?? {
      uses: [],
      types: new Set<string>(),
      children: new Set<string>(),
      attrs: new Set<string>(),
      documented: false,
    };
    acc.uses.push({
      ownerKey: u.ownerKey,
      global: u.global,
      ...(u.typeLabel !== undefined ? { typeLabel: u.typeLabel } : {}),
      ...(u.line !== undefined ? { line: u.line } : {}),
      ...(u.documentation !== undefined ? { documentation: u.documentation } : {}),
    });
    if (u.typeLabel !== undefined) acc.types.add(u.typeLabel);
    if (u.documentation !== undefined) acc.documented = true;
    const eff = effOfUse(u);
    for (const c of eff.elements) acc.children.add(c.name);
    for (const a of eff.attributes) {
      if (a.wildcard) continue;
      acc.attrs.add(a.name);
      const aa = attrAcc.get(a.name) ?? { types: new Set<string>(), elements: new Set<string>() };
      if (a.typeLabel !== undefined) aa.types.add(a.typeLabel);
      aa.elements.add(u.name);
      attrAcc.set(a.name, aa);
    }
    elementAcc.set(u.name, acc);
  }
  const parents = new Map<string, Set<string>>();
  for (const [name, acc] of elementAcc) {
    for (const child of acc.children) {
      const set = parents.get(child) ?? new Set<string>();
      set.add(name);
      parents.set(child, set);
    }
  }
  // Elements that only appear as `ref=` children still need an entry.
  for (const child of parents.keys()) {
    if (!elementAcc.has(child)) {
      elementAcc.set(child, {
        uses: [],
        types: new Set<string>(),
        children: new Set<string>(),
        attrs: new Set<string>(),
        documented: false,
      });
    }
  }
  const sorted = (s: Iterable<string>): string[] => [...s].sort((a, b) => a.localeCompare(b));
  const elementNames = new Map<string, XsdElementName>(
    sorted(elementAcc.keys()).map((name) => {
      const a = elementAcc.get(name) as NonNullable<ReturnType<typeof elementAcc.get>>;
      return [
        name,
        {
          name,
          uses: a.uses,
          typeLabels: sorted(a.types),
          children: sorted(a.children),
          parents: sorted(parents.get(name) ?? []),
          attributes: sorted(a.attrs),
          documented: a.documented,
        },
      ];
    }),
  );
  const attributeNames = new Map<string, XsdAttributeName>(
    sorted(attrAcc.keys()).map((name) => {
      const a = attrAcc.get(name) as NonNullable<ReturnType<typeof attrAcc.get>>;
      return [name, { name, typeLabels: sorted(a.types), elements: sorted(a.elements) }];
    }),
  );

  const decls = order.map((k) => drafts.get(k) as XsdDecl);
  return {
    ok: true,
    index: {
      targetNamespace: attr(schema, 'targetNamespace') ?? '',
      elementFormQualified: attr(schema, 'elementFormDefault') === 'qualified',
      decls,
      byKey: new Map(decls.map((d) => [d.key, d])),
      elementNames,
      attributeNames,
    },
  };
}
