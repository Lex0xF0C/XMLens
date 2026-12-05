import type { XsdAttributeUse, XsdContent, XsdDecl, XsdIndex, XsdModelNode } from './xsdIndex';
import type { XsdFacet } from './xsdSchemaDom';

export interface XsdSampleOptions {
  /** Also emit optional attributes and one instance of optional elements. */
  readonly includeOptional: boolean;
  /** Add XML comments with the first line of each description and notes on choices. */
  readonly comments: boolean;
  /** Maximum nesting depth (default 8). */
  readonly maxDepth?: number;
  /** Maximum number of elements emitted (default 500). */
  readonly maxElements?: number;
}

export interface XsdSampleResult {
  readonly xml: string;
  /** True when the depth or element limit cut the sample short. */
  readonly truncated: boolean;
}

const BUILTIN_SAMPLES: Readonly<Record<string, string>> = {
  boolean: 'true',
  date: '2000-01-01',
  dateTime: '2000-01-01T00:00:00',
  time: '00:00:00',
  gYear: '2000',
  gYearMonth: '2000-01',
  duration: 'P1D',
  anyURI: 'http://example.com/',
  language: 'en',
  base64Binary: 'AA==',
  hexBinary: '00',
  ID: 'id1',
  IDREF: 'id1',
  NCName: 'name1',
  Name: 'name1',
  NMTOKEN: 'token1',
  QName: 'name1',
  decimal: '1.0',
  float: '1.0',
  double: '1.0',
  positiveInteger: '1',
};
const INTEGER_TYPES = new Set([
  'int',
  'integer',
  'long',
  'short',
  'byte',
  'nonNegativeInteger',
  'unsignedInt',
  'unsignedLong',
  'unsignedShort',
  'unsignedByte',
  'negativeInteger',
  'nonPositiveInteger',
]);

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function escapeComment(text: string): string {
  return text.replace(/--+/g, '-').replace(/-$/, '');
}

function firstLine(doc: string | undefined): string | undefined {
  if (doc === undefined) return undefined;
  const line = doc.split('\n')[0]?.replace(/^\[[^\]]+\]\s*/, '') ?? '';
  const trimmed = line.length > 100 ? `${line.slice(0, 97)}...` : line;
  return trimmed === '' ? undefined : trimmed;
}

/** A plausible value for a built-in or restricted simple type; first enumeration value if any. */
export function sampleSimpleValue(
  typeLabel: string | undefined,
  baseType: string | undefined,
  facets: readonly XsdFacet[] | undefined,
): string {
  const enumValue = facets?.find((f) => f.name === 'enumeration');
  if (enumValue !== undefined) return enumValue.value;
  const raw = baseType ?? typeLabel ?? 'string';
  const local = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
  let value = BUILTIN_SAMPLES[local] ?? (INTEGER_TYPES.has(local) ? '0' : 'text');
  const minLength = Number(
    facets?.find((f) => f.name === 'minLength' || f.name === 'length')?.value,
  );
  if (Number.isFinite(minLength) && minLength > value.length && value === 'text') {
    value = 'a'.repeat(Math.min(minLength, 200));
  }
  const minInc = facets?.find((f) => f.name === 'minInclusive')?.value;
  if (minInc !== undefined && INTEGER_TYPES.has(local)) value = minInc;
  return value;
}

/**
 * Generates a minimal example instance of a global element from the index: required attributes and
 * elements (plus optional ones on request), the first alternative of each choice, and the first
 * enumeration value or a type-typical value for text. It is a reading aid: patterns, keys, and
 * co-occurrence constraints are not checked, so the result may not validate.
 */
export function generateXsdSample(
  index: XsdIndex,
  elementKey: string,
  options: XsdSampleOptions,
): XsdSampleResult | undefined {
  const root = index.byKey.get(elementKey);
  if (root === undefined || root.kind !== 'element') return undefined;
  const maxDepth = options.maxDepth ?? 8;
  const maxElements = options.maxElements ?? 500;
  const tns = index.targetNamespace;
  const lines: string[] = [];
  let count = 0;
  let truncated = false;

  // Global elements are always namespace-qualified; locals only under elementFormDefault="qualified"
  // (then the default namespace covers everything and no prefix is needed).
  const qname = (name: string, global: boolean): string =>
    tns === '' || index.elementFormQualified || !global ? name : `tns:${name}`;

  const simpleOf = (
    typeKey: string | undefined,
    typeLabel: string | undefined,
  ): { value: string } => {
    const d: XsdDecl | undefined = typeKey === undefined ? undefined : index.byKey.get(typeKey);
    if (d?.simple !== undefined) {
      return { value: sampleSimpleValue(d.name, d.simple.base, d.simple.facets) };
    }
    return { value: sampleSimpleValue(typeLabel, undefined, undefined) };
  };

  const attrValue = (a: XsdAttributeUse): string =>
    a.fixedValue ?? a.defaultValue ?? sampleSimpleValue(a.typeLabel, a.baseType, a.facets);

  interface Spec {
    readonly name: string;
    readonly global: boolean;
    readonly typeKey?: string;
    readonly typeLabel?: string;
    readonly content?: XsdContent;
    readonly attributes: readonly XsdAttributeUse[];
    readonly documentation?: string;
  }

  const specOfDecl = (d: XsdDecl): Spec => ({
    name: d.name,
    global: true,
    ...(d.typeKey !== undefined ? { typeKey: d.typeKey } : {}),
    ...(d.typeLabel !== undefined ? { typeLabel: d.typeLabel } : {}),
    ...(d.content !== undefined ? { content: d.content } : {}),
    attributes: d.attributes,
    ...(d.documentation !== undefined ? { documentation: d.documentation } : {}),
  });

  const specOfParticle = (p: Extract<XsdModelNode, { kind: 'element' }>): Spec | undefined => {
    if (p.ref) {
      const d = p.declKey === undefined ? undefined : index.byKey.get(p.declKey);
      return d === undefined ? { name: p.name, global: true, attributes: [] } : specOfDecl(d);
    }
    const typeDecl = p.typeKey === undefined ? undefined : index.byKey.get(p.typeKey);
    return {
      name: p.name,
      global: false,
      ...(p.typeKey !== undefined ? { typeKey: p.typeKey } : {}),
      ...(p.typeLabel !== undefined ? { typeLabel: p.typeLabel } : {}),
      ...(p.content !== undefined ? { content: p.content } : {}),
      attributes: p.content?.effective?.attributes ?? typeDecl?.attributes ?? [],
      ...(p.documentation !== undefined ? { documentation: p.documentation } : {}),
    };
  };

  const complexContentOf = (spec: Spec): XsdContent | undefined => {
    if (spec.content !== undefined) return spec.content;
    const d = spec.typeKey === undefined ? undefined : index.byKey.get(spec.typeKey);
    return d?.kind === 'complexType' ? d.content : undefined;
  };

  const emitModel = (
    model: XsdModelNode | undefined,
    depth: number,
    stack: readonly string[],
    forceFirst: boolean,
  ): void => {
    if (model === undefined) return;
    const repeat = (): number => {
      const min = Number.parseInt(model.min, 10) || 0;
      if (min === 0) return forceFirst || options.includeOptional ? 1 : 0;
      return Math.min(min, 3);
    };
    switch (model.kind) {
      case 'sequence':
      case 'all': {
        const n = repeat();
        for (let r = 0; r < n; r += 1) {
          for (const item of model.items) emitModel(item, depth, stack, false);
        }
        return;
      }
      case 'choice': {
        const n = repeat();
        for (let r = 0; r < n; r += 1) {
          const first = model.items[0];
          if (options.comments && model.items.length > 1) {
            const alts = model.items
              .map((i) => (i.kind === 'element' ? i.name : i.kind))
              .join(' | ');
            lines.push(`${'  '.repeat(depth)}<!-- choice: ${escapeComment(alts)} -->`);
          }
          emitModel(first, depth, stack, true);
        }
        return;
      }
      case 'group': {
        const n = repeat();
        const g = model.key === undefined ? undefined : index.byKey.get(model.key);
        if (g === undefined || stack.includes(g.key)) return;
        for (let r = 0; r < n; r += 1) emitModel(g.content?.model, depth, [...stack, g.key], false);
        return;
      }
      case 'any':
        if (options.comments && (Number.parseInt(model.min, 10) || 0) > 0) {
          lines.push(
            `${'  '.repeat(depth)}<!-- any element (${escapeComment(model.namespace)}) -->`,
          );
        }
        return;
      case 'element': {
        const n = repeat();
        const spec = specOfParticle(model);
        if (spec === undefined) return;
        for (let r = 0; r < n; r += 1) emitElement(spec, depth, stack);
      }
    }
  };

  const emitContent = (
    content: XsdContent | undefined,
    depth: number,
    stack: readonly string[],
  ): void => {
    if (content === undefined) return;
    const base = content.base;
    if (base?.derivation === 'extension' && base.key !== undefined && !stack.includes(base.key)) {
      emitContent(index.byKey.get(base.key)?.content, depth, [...stack, base.key]);
    }
    emitModel(content.model, depth, stack, false);
  };

  const emitElement = (spec: Spec, depth: number, stack: readonly string[]): void => {
    if (count >= maxElements) {
      truncated = true;
      return;
    }
    const pad = '  '.repeat(depth);
    const name = qname(spec.name, spec.global);
    const recursionKey = spec.typeKey ?? `${spec.name}`;
    if (depth >= maxDepth || stack.filter((k) => k === recursionKey).length >= 2) {
      if (options.comments) lines.push(`${pad}<!-- ${escapeComment(spec.name)}: nesting limit -->`);
      truncated = true;
      return;
    }
    count += 1;
    const doc = options.comments ? firstLine(spec.documentation) : undefined;
    if (doc !== undefined) lines.push(`${pad}<!-- ${escapeComment(doc)} -->`);
    const attrs = spec.attributes
      .filter((a) => !a.wildcard && (a.required || options.includeOptional))
      .map((a) => ` ${a.name}="${escapeXml(attrValue(a))}"`)
      .join('');
    const nsDecl =
      depth === 0 && tns !== ''
        ? index.elementFormQualified
          ? ` xmlns="${escapeXml(tns)}"`
          : ` xmlns:tns="${escapeXml(tns)}"`
        : '';
    const content = complexContentOf(spec);
    const before = lines.length;
    const inner = [...stack, recursionKey];
    // Reserve the opening-tag slot; children are appended after it.
    lines.push('');
    if (content === undefined) {
      const simpleKey = spec.typeKey?.startsWith('simpleType:') === true ? spec.typeKey : undefined;
      const text = simpleOf(simpleKey, spec.typeLabel).value;
      const isSimple = spec.typeLabel !== 'anyType' && spec.typeLabel !== '(anonymous)';
      lines[before] = isSimple
        ? `${pad}<${name}${nsDecl}${attrs}>${escapeXml(text)}</${name}>`
        : `${pad}<${name}${nsDecl}${attrs}/>`;
      return;
    }
    emitContent(content, depth + 1, inner);
    if (lines.length === before + 1) {
      const isSimpleContent = content.base?.simple === true;
      const text = isSimpleContent ? simpleOf(content.base?.key, content.base?.label).value : '';
      lines[before] =
        text !== ''
          ? `${pad}<${name}${nsDecl}${attrs}>${escapeXml(text)}</${name}>`
          : `${pad}<${name}${nsDecl}${attrs}/>`;
      return;
    }
    lines[before] = `${pad}<${name}${nsDecl}${attrs}>`;
    lines.push(`${pad}</${name}>`);
  };

  emitElement(specOfDecl(root), 0, []);
  return { xml: lines.join('\n'), truncated };
}
