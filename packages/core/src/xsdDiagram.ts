import { checkWellFormedness } from './wellFormedness';
import { buildXmlTree, type XNode } from './xpath/xmlTree';

const XSD_NS = 'http://www.w3.org/2001/XMLSchema';

export type XsdDiagramKind =
  'element' | 'sequence' | 'choice' | 'all' | 'any' | 'attribute' | 'recursive' | 'external';

/** One box of the schema structure diagram (a content-model tree). */
export interface XsdDiagramNode {
  readonly id: number;
  readonly kind: XsdDiagramKind;
  /** Element/attribute name, compositor name, or `*` for wildcards. */
  readonly label: string;
  /** Type name or derivation note (for example `xs:string` or `extension of BaseType`). */
  readonly typeLabel?: string;
  /** Particle cardinality as written (`minOccurs` default `1`, `maxOccurs` default `1`). */
  readonly minOccurs: string;
  readonly maxOccurs: string;
  /** For attributes: whether `use="required"`. */
  readonly required?: boolean;
  /** First `xs:documentation` text of an element, trimmed and shortened. */
  readonly documentation?: string;
  readonly children: readonly XsdDiagramNode[];
}

export interface XsdDiagramOptions {
  /** Global element to use as the diagram root (default: the first global element). */
  readonly rootElement?: string;
  /**
   * Texts of other schema documents (for example the `xs:include`/`xs:import` closure from a
   * `ResourceBundle`) whose global declarations are merged after the main document's. Declarations
   * match by local name; the main document wins on a name clash. Unparseable texts are skipped.
   */
  readonly additionalSchemas?: readonly string[];
  /** Maximum number of diagram boxes (default 1,500). */
  readonly maxBoxes?: number;
  /** Maximum nesting depth (default 30). */
  readonly maxDepth?: number;
  /** Maximum XML nodes of the schema document (default 500,000). */
  readonly maxNodes?: number;
}

export type XsdDiagramResult =
  | {
      readonly ok: true;
      readonly targetNamespace: string;
      /** Names of all global elements, in document order. */
      readonly globalElements: readonly string[];
      readonly rootElement: string;
      readonly root: XsdDiagramNode;
      /** True when the box or depth limit cut the diagram short. */
      readonly truncated: boolean;
    }
  | {
      readonly ok: false;
      readonly reason:
        'empty' | 'not-well-formed' | 'not-schema' | 'no-elements' | 'unknown-root' | 'limit';
    };

function attr(node: XNode, name: string): string | undefined {
  return node.attributes.find((a) => a.qname === name)?.value;
}

function xsChildren(node: XNode, ...locals: string[]): XNode[] {
  return node.children.filter(
    (c) =>
      c.kind === 'element' &&
      c.namespaceURI === XSD_NS &&
      (locals.length === 0 || locals.includes(c.localName)),
  );
}

interface QName {
  readonly ns: string;
  readonly local: string;
}

function resolveQName(el: XNode, raw: string): QName {
  const i = raw.indexOf(':');
  if (i < 0) {
    return { ns: el.namespaces.get('') ?? '', local: raw };
  }
  return { ns: el.namespaces.get(raw.slice(0, i)) ?? '', local: raw.slice(i + 1) };
}

function documentationOf(el: XNode): string | undefined {
  const ann = xsChildren(el, 'annotation')[0];
  const doc = ann ? xsChildren(ann, 'documentation')[0] : undefined;
  if (!doc) {
    return undefined;
  }
  const text = doc.children
    .filter((c) => c.kind === 'text')
    .map((c) => c.value)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? undefined : text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

/**
 * Builds a read-only structure diagram of an XSD 1.0 document: the content model of one global
 * element, with named types, groups, attribute groups, element references, and `extension` bases
 * expanded in place. Recursive structures stop at a `recursive` box. Only the single schema document
 * is read (imports/includes are shown as `external` boxes), and nothing is fetched. Pure and DOM-free.
 */
export function buildXsdDiagram(
  xsdText: string,
  options: XsdDiagramOptions = {},
): XsdDiagramResult {
  if (xsdText.trim() === '') {
    return { ok: false, reason: 'empty' };
  }
  if (!checkWellFormedness(xsdText).wellFormed) {
    return { ok: false, reason: 'not-well-formed' };
  }
  const tree = buildXmlTree(xsdText, options.maxNodes ?? 500_000);
  if (tree.truncated) {
    return { ok: false, reason: 'limit' };
  }
  const schema = tree.document.children.find((c) => c.kind === 'element');
  if (!schema || schema.namespaceURI !== XSD_NS || schema.localName !== 'schema') {
    return { ok: false, reason: 'not-schema' };
  }
  const targetNamespace = attr(schema, 'targetNamespace') ?? '';
  const schemas: XNode[] = [schema];
  for (const extra of options.additionalSchemas ?? []) {
    if (!checkWellFormedness(extra).wellFormed) {
      continue;
    }
    const extraTree = buildXmlTree(extra, options.maxNodes ?? 500_000);
    const extraRoot = extraTree.document.children.find((c) => c.kind === 'element');
    if (
      !extraTree.truncated &&
      extraRoot !== undefined &&
      extraRoot.namespaceURI === XSD_NS &&
      extraRoot.localName === 'schema'
    ) {
      schemas.push(extraRoot);
    }
  }
  const byName = (kind: string): Map<string, XNode> => {
    const map = new Map<string, XNode>();
    for (const s of schemas) {
      for (const c of xsChildren(s, kind)) {
        const name = attr(c, 'name');
        if (name !== undefined && !map.has(name)) {
          map.set(name, c);
        }
      }
    }
    return map;
  };
  const elements = byName('element');
  const complexTypes = byName('complexType');
  const simpleTypes = byName('simpleType');
  const groups = byName('group');
  const attributeGroups = byName('attributeGroup');
  const globalElements = [...elements.keys()];
  if (globalElements.length === 0) {
    return { ok: false, reason: 'no-elements' };
  }
  const rootElement = options.rootElement ?? globalElements[0] ?? '';
  const rootDecl = elements.get(rootElement);
  if (rootDecl === undefined) {
    return { ok: false, reason: 'unknown-root' };
  }

  const maxBoxes = options.maxBoxes ?? 1_500;
  const maxDepth = options.maxDepth ?? 30;
  let nextId = 0;
  let truncated = false;

  const make = (
    kind: XsdDiagramKind,
    label: string,
    extra: Partial<Omit<XsdDiagramNode, 'id' | 'kind' | 'label' | 'children'>>,
    children: XsdDiagramNode[],
  ): XsdDiagramNode => ({
    id: nextId++,
    kind,
    label,
    minOccurs: extra.minOccurs ?? '1',
    maxOccurs: extra.maxOccurs ?? '1',
    ...(extra.typeLabel !== undefined ? { typeLabel: extra.typeLabel } : {}),
    ...(extra.required !== undefined ? { required: extra.required } : {}),
    ...(extra.documentation !== undefined ? { documentation: extra.documentation } : {}),
    children,
  });
  const occurs = (el: XNode) => ({
    minOccurs: attr(el, 'minOccurs') ?? '1',
    maxOccurs: attr(el, 'maxOccurs') ?? '1',
  });
  const room = (depth: number): boolean => {
    if (nextId >= maxBoxes || depth > maxDepth) {
      truncated = true;
      return false;
    }
    return true;
  };

  const typeName = (el: XNode, raw: string): { label: string; builtin: boolean; local: string } => {
    const q = resolveQName(el, raw);
    return { label: raw, builtin: q.ns === XSD_NS, local: q.local };
  };

  // Content of a complexType (or complexContent derivation) as particle/attribute boxes.
  const complexContent = (ct: XNode, stack: readonly string[], depth: number): XsdDiagramNode[] => {
    const out: XsdDiagramNode[] = [];
    const content = xsChildren(ct, 'complexContent')[0];
    const simple = xsChildren(ct, 'simpleContent')[0];
    const derivation =
      (content ?? simple)
        ? xsChildren((content ?? simple) as XNode, 'extension', 'restriction')[0]
        : undefined;
    const holder = derivation ?? ct;
    if (derivation !== undefined && content !== undefined && derivation.localName === 'extension') {
      const baseRaw = attr(derivation, 'base');
      if (baseRaw !== undefined) {
        const base = typeName(derivation, baseRaw);
        const baseType = base.builtin ? undefined : complexTypes.get(base.local);
        if (baseType !== undefined && !stack.includes(`type:${base.local}`)) {
          out.push(...complexContent(baseType, [...stack, `type:${base.local}`], depth + 1));
        }
      }
    }
    for (const child of holder.children) {
      if (child.kind !== 'element' || child.namespaceURI !== XSD_NS) {
        continue;
      }
      if (!room(depth)) {
        break;
      }
      const node = particleOrAttribute(child, stack, depth);
      if (node !== undefined) {
        out.push(...node);
      }
    }
    return out;
  };

  const particleOrAttribute = (
    n: XNode,
    stack: readonly string[],
    depth: number,
  ): XsdDiagramNode[] | undefined => {
    switch (n.localName) {
      case 'sequence':
      case 'choice':
      case 'all': {
        const kids: XsdDiagramNode[] = [];
        for (const c of n.children) {
          if (c.kind === 'element' && c.namespaceURI === XSD_NS && room(depth + 1)) {
            kids.push(...(particleOrAttribute(c, stack, depth + 1) ?? []));
          }
        }
        return [make(n.localName as XsdDiagramKind, n.localName, occurs(n), kids)];
      }
      case 'element':
        return [elementBox(n, stack, depth + 1)];
      case 'any':
        return [make('any', '*', { ...occurs(n), typeLabel: attr(n, 'namespace') ?? '##any' }, [])];
      case 'group': {
        const ref = attr(n, 'ref');
        const key = ref === undefined ? undefined : resolveQName(n, ref).local;
        const grp = key === undefined ? undefined : groups.get(key);
        if (key === undefined || grp === undefined) {
          return [make('external', ref ?? 'group', { ...occurs(n), typeLabel: 'group' }, [])];
        }
        if (stack.includes(`group:${key}`)) {
          return [make('recursive', key, { ...occurs(n), typeLabel: 'group' }, [])];
        }
        const inner = grp.children.filter(
          (c) =>
            c.kind === 'element' &&
            c.namespaceURI === XSD_NS &&
            ['sequence', 'choice', 'all'].includes(c.localName),
        );
        const kids = inner.flatMap(
          (c) => particleOrAttribute(c, [...stack, `group:${key}`], depth + 1) ?? [],
        );
        return kids.map((k, i) => (i === 0 ? { ...k, ...occursOverride(n, k) } : k));
      }
      case 'attribute': {
        const name = attr(n, 'name') ?? attr(n, 'ref') ?? '?';
        const type = attr(n, 'type');
        return [
          make(
            'attribute',
            name,
            {
              ...(type !== undefined ? { typeLabel: type } : {}),
              required: attr(n, 'use') === 'required',
            },
            [],
          ),
        ];
      }
      case 'attributeGroup': {
        const ref = attr(n, 'ref');
        const key = ref === undefined ? undefined : resolveQName(n, ref).local;
        const grp = key === undefined ? undefined : attributeGroups.get(key);
        if (key === undefined || grp === undefined) {
          return [make('external', ref ?? 'attributeGroup', { typeLabel: 'attributeGroup' }, [])];
        }
        if (stack.includes(`ag:${key}`)) {
          return [make('recursive', key, { typeLabel: 'attributeGroup' }, [])];
        }
        return grp.children
          .filter((c) => c.kind === 'element' && c.namespaceURI === XSD_NS)
          .flatMap((c) => particleOrAttribute(c, [...stack, `ag:${key}`], depth + 1) ?? []);
      }
      case 'anyAttribute':
        return [make('any', '@*', { typeLabel: attr(n, 'namespace') ?? '##any' }, [])];
      default:
        return undefined;
    }
  };

  const occursOverride = (groupRef: XNode, first: XsdDiagramNode) => ({
    minOccurs: attr(groupRef, 'minOccurs') ?? first.minOccurs,
    maxOccurs: attr(groupRef, 'maxOccurs') ?? first.maxOccurs,
  });

  const elementBox = (el: XNode, stack: readonly string[], depth: number): XsdDiagramNode => {
    const ref = attr(el, 'ref');
    let decl = el;
    let name = attr(el, 'name') ?? '?';
    if (ref !== undefined) {
      name = resolveQName(el, ref).local;
      const target = elements.get(name);
      if (target === undefined) {
        return make('external', ref, { ...occurs(el), typeLabel: 'element' }, []);
      }
      if (stack.includes(`el:${name}`)) {
        return make('recursive', name, occurs(el), []);
      }
      decl = target;
    }
    const nextStack = [...stack, `el:${name}`];
    const doc = documentationOf(decl);
    const base = { ...occurs(el), ...(doc !== undefined ? { documentation: doc } : {}) };
    const typeRaw = attr(decl, 'type');
    if (typeRaw !== undefined) {
      const t = typeName(decl, typeRaw);
      const ct = t.builtin ? undefined : complexTypes.get(t.local);
      if (ct !== undefined) {
        if (stack.includes(`type:${t.local}`)) {
          return make('element', name, { ...base, typeLabel: `${typeRaw} (recursive)` }, []);
        }
        return make(
          'element',
          name,
          { ...base, typeLabel: typeRaw },
          room(depth) ? complexContent(ct, [...nextStack, `type:${t.local}`], depth) : [],
        );
      }
      const known = t.builtin || simpleTypes.has(t.local);
      return make(
        'element',
        name,
        { ...base, typeLabel: known ? typeRaw : `${typeRaw} (external)` },
        [],
      );
    }
    const inline = xsChildren(decl, 'complexType')[0];
    if (inline !== undefined) {
      return make(
        'element',
        name,
        base,
        room(depth) ? complexContent(inline, nextStack, depth) : [],
      );
    }
    const inlineSimple = xsChildren(decl, 'simpleType')[0];
    if (inlineSimple !== undefined) {
      return make('element', name, { ...base, typeLabel: 'simpleType' }, []);
    }
    return make('element', name, { ...base, typeLabel: 'anyType' }, []);
  };

  const root = elementBox(rootDecl, [], 0);
  return { ok: true, targetNamespace, globalElements, rootElement, root, truncated };
}

/** Flattens a diagram into indented text lines (used as the accessible text alternative). */
export function describeXsdDiagram(root: XsdDiagramNode): string[] {
  const lines: string[] = [];
  const walk = (n: XsdDiagramNode, depth: number): void => {
    const card =
      n.kind === 'attribute'
        ? n.required === true
          ? ' [required]'
          : ' [optional]'
        : n.minOccurs === '1' && n.maxOccurs === '1'
          ? ''
          : ` [${n.minOccurs}..${n.maxOccurs}]`;
    const prefix = n.kind === 'attribute' ? '@' : '';
    const type = n.typeLabel !== undefined ? ` : ${n.typeLabel}` : '';
    const kind = n.kind === 'element' || n.kind === 'attribute' ? '' : ` (${n.kind})`;
    lines.push(`${'  '.repeat(depth)}${prefix}${n.label}${type}${kind}${card}`);
    for (const c of n.children) {
      walk(c, depth + 1);
    }
  };
  walk(root, 0);
  return lines;
}
