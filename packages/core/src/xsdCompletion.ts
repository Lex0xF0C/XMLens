import { checkWellFormedness } from './wellFormedness';
import { buildXmlTree, type XNode } from './xpath/xmlTree';

const XSD_NS = 'http://www.w3.org/2001/XMLSchema';

/** One attribute offered for completion. */
export interface XsdCompletionAttribute {
  readonly name: string;
  readonly required: boolean;
  /** Enumerated values (`xs:enumeration`, or `true`/`false` for `xs:boolean`), when known. */
  readonly values?: readonly string[];
}

/** One element name with the children and attributes that the schema allows inside it. */
export interface XsdCompletionElement {
  readonly name: string;
  readonly children: readonly string[];
  readonly attributes: readonly XsdCompletionAttribute[];
}

export interface XsdCompletionSchema {
  /** Local names of global elements (valid document roots). */
  readonly roots: readonly string[];
  readonly elements: readonly XsdCompletionElement[];
}

export interface XsdCompletionOptions {
  /** Texts of further schema documents (include/import closure); the first definition wins. */
  readonly additionalSchemas?: readonly string[];
  readonly maxNodes?: number;
}

export type XsdCompletionResult =
  | { readonly ok: true; readonly schema: XsdCompletionSchema }
  | { readonly ok: false; readonly reason: 'empty' | 'not-well-formed' | 'not-schema' | 'limit' };

function attr(node: XNode, name: string): string | undefined {
  return node.attributes.find((a) => a.qname === name)?.value;
}

function xsKids(node: XNode, ...locals: string[]): XNode[] {
  return node.children.filter(
    (c) =>
      c.kind === 'element' &&
      c.namespaceURI === XSD_NS &&
      (locals.length === 0 || locals.includes(c.localName)),
  );
}

function localName(raw: string): string {
  const i = raw.indexOf(':');
  return i < 0 ? raw : raw.slice(i + 1);
}

function isXsBuiltin(node: XNode, raw: string): boolean {
  const i = raw.indexOf(':');
  return (node.namespaces.get(i < 0 ? '' : raw.slice(0, i)) ?? '') === XSD_NS;
}

function parseSchema(text: string, maxNodes: number): XNode | 'not-well-formed' | 'limit' | null {
  if (!checkWellFormedness(text).wellFormed) return 'not-well-formed';
  const tree = buildXmlTree(text, maxNodes);
  if (tree.truncated) return 'limit';
  const root = tree.document.children.find((c) => c.kind === 'element');
  return root !== undefined && root.namespaceURI === XSD_NS && root.localName === 'schema'
    ? root
    : null;
}

/**
 * Derives editor completion data from an XSD 1.0 document: for every element name the allowed child
 * element names and attributes (with enumerated values). Content models are flattened (order and
 * cardinality are ignored), named types, groups, attribute groups, element references, and
 * `extension` bases are expanded, and elements that share a name in different contexts are merged.
 * Names are local names; namespace prefixes are not considered. Pure and DOM-free.
 */
export function buildXsdCompletionSchema(
  xsdText: string,
  options: XsdCompletionOptions = {},
): XsdCompletionResult {
  if (xsdText.trim() === '') return { ok: false, reason: 'empty' };
  const maxNodes = options.maxNodes ?? 500_000;
  const main = parseSchema(xsdText, maxNodes);
  if (main === 'not-well-formed' || main === 'limit') return { ok: false, reason: main };
  if (main === null) return { ok: false, reason: 'not-schema' };
  const schemas: XNode[] = [main];
  for (const extra of options.additionalSchemas ?? []) {
    const parsed = parseSchema(extra, maxNodes);
    if (parsed !== null && parsed !== 'not-well-formed' && parsed !== 'limit') schemas.push(parsed);
  }
  const byName = (kind: string): Map<string, XNode> => {
    const map = new Map<string, XNode>();
    for (const s of schemas) {
      for (const c of xsKids(s, kind)) {
        const name = attr(c, 'name');
        if (name !== undefined && !map.has(name)) map.set(name, c);
      }
    }
    return map;
  };
  const globalElements = byName('element');
  const complexTypes = byName('complexType');
  const simpleTypes = byName('simpleType');
  const groups = byName('group');
  const attributeGroups = byName('attributeGroup');

  const enumValues = (simple: XNode): string[] => {
    const restriction = xsKids(simple, 'restriction')[0];
    return restriction === undefined
      ? []
      : xsKids(restriction, 'enumeration')
          .map((e) => attr(e, 'value'))
          .filter((v): v is string => v !== undefined);
  };
  const valuesFor = (decl: XNode): readonly string[] | undefined => {
    const inline = xsKids(decl, 'simpleType')[0];
    if (inline !== undefined) {
      const v = enumValues(inline);
      return v.length > 0 ? v : undefined;
    }
    const type = attr(decl, 'type');
    if (type === undefined) return undefined;
    if (isXsBuiltin(decl, type))
      return localName(type) === 'boolean' ? ['true', 'false'] : undefined;
    const named = simpleTypes.get(localName(type));
    const v = named === undefined ? [] : enumValues(named);
    return v.length > 0 ? v : undefined;
  };

  interface Info {
    readonly children: Set<string>;
    readonly attributes: Map<string, { required: boolean; values?: readonly string[] }>;
  }
  const infos = new Map<string, Info>();
  const infoFor = (name: string): Info => {
    let info = infos.get(name);
    if (info === undefined) {
      info = { children: new Set(), attributes: new Map() };
      infos.set(name, info);
    }
    return info;
  };

  const collect = (node: XNode, into: Info, seen: Set<string>): void => {
    for (const c of xsKids(node)) {
      switch (c.localName) {
        case 'sequence':
        case 'choice':
        case 'all':
        case 'complexContent':
        case 'simpleContent':
          collect(c, into, seen);
          break;
        case 'extension':
        case 'restriction': {
          const base = attr(c, 'base');
          const baseType =
            c.localName === 'extension' && base !== undefined && !isXsBuiltin(c, base)
              ? complexTypes.get(localName(base))
              : undefined;
          if (baseType !== undefined && !seen.has(`t:${localName(base ?? '')}`)) {
            seen.add(`t:${localName(base ?? '')}`);
            collect(baseType, into, seen);
          }
          collect(c, into, seen);
          break;
        }
        case 'element': {
          const name =
            attr(c, 'name') ??
            (attr(c, 'ref') !== undefined ? localName(attr(c, 'ref') ?? '') : undefined);
          if (name !== undefined) into.children.add(name);
          break;
        }
        case 'group': {
          const ref = attr(c, 'ref');
          const key = ref === undefined ? undefined : `g:${localName(ref)}`;
          const grp = ref === undefined ? undefined : groups.get(localName(ref));
          if (key !== undefined && grp !== undefined && !seen.has(key)) {
            seen.add(key);
            collect(grp, into, seen);
          }
          break;
        }
        case 'attribute': {
          const name =
            attr(c, 'name') ??
            (attr(c, 'ref') !== undefined ? localName(attr(c, 'ref') ?? '') : undefined);
          if (name !== undefined && attr(c, 'use') !== 'prohibited') {
            const values = valuesFor(c);
            into.attributes.set(name, {
              required: attr(c, 'use') === 'required',
              ...(values !== undefined ? { values } : {}),
            });
          }
          break;
        }
        case 'attributeGroup': {
          const ref = attr(c, 'ref');
          const key = ref === undefined ? undefined : `a:${localName(ref)}`;
          const grp = ref === undefined ? undefined : attributeGroups.get(localName(ref));
          if (key !== undefined && grp !== undefined && !seen.has(key)) {
            seen.add(key);
            collect(grp, into, seen);
          }
          break;
        }
        default:
          break;
      }
    }
  };

  const declare = (decl: XNode): void => {
    const name = attr(decl, 'name');
    if (name === undefined) return;
    const info = infoFor(name);
    const inline = xsKids(decl, 'complexType')[0];
    if (inline !== undefined) {
      collect(inline, info, new Set());
      return;
    }
    const type = attr(decl, 'type');
    const named =
      type !== undefined && !isXsBuiltin(decl, type)
        ? complexTypes.get(localName(type))
        : undefined;
    if (named !== undefined) collect(named, info, new Set([`t:${localName(type ?? '')}`]));
  };

  const walk = (node: XNode): void => {
    for (const c of node.children) {
      if (c.kind !== 'element') continue;
      if (c.namespaceURI === XSD_NS && c.localName === 'element') declare(c);
      walk(c);
    }
  };
  for (const s of schemas) walk(s);
  // Elements that are only referenced (no declaration of their own in a walked schema) still exist.
  for (const info of [...infos.values()]) {
    for (const child of info.children) infoFor(child);
  }

  const elements: XsdCompletionElement[] = [...infos.entries()].map(([name, info]) => ({
    name,
    children: [...info.children].sort(),
    attributes: [...info.attributes.entries()]
      .map(([n, a]) => ({
        name: n,
        required: a.required,
        ...(a.values !== undefined ? { values: a.values } : {}),
      }))
      .sort((x, y) => x.name.localeCompare(y.name)),
  }));
  return {
    ok: true,
    schema: { roots: [...globalElements.keys()], elements },
  };
}
