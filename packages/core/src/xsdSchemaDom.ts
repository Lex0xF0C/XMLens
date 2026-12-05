import type { XNode } from './xpath/xmlTree';

export const XSD_NS = 'http://www.w3.org/2001/XMLSchema';

/** One XSD restriction facet, for example `{ name: 'enumeration', value: 'open' }`. */
export interface XsdFacet {
  readonly name: string;
  readonly value: string;
}

export const FACET_NAMES = [
  'enumeration',
  'pattern',
  'length',
  'minLength',
  'maxLength',
  'minInclusive',
  'maxInclusive',
  'minExclusive',
  'maxExclusive',
  'totalDigits',
  'fractionDigits',
  'whiteSpace',
];

export function attr(node: XNode, name: string): string | undefined {
  return node.attributes.find((a) => a.qname === name)?.value;
}

export function xsChildren(node: XNode, ...locals: string[]): XNode[] {
  return node.children.filter(
    (c) =>
      c.kind === 'element' &&
      c.namespaceURI === XSD_NS &&
      (locals.length === 0 || locals.includes(c.localName)),
  );
}

export interface QName {
  readonly ns: string;
  readonly local: string;
}

export function resolveQName(el: XNode, raw: string): QName {
  const i = raw.indexOf(':');
  if (i < 0) {
    return { ns: el.namespaces.get('') ?? '', local: raw };
  }
  return { ns: el.namespaces.get(raw.slice(0, i)) ?? '', local: raw.slice(i + 1) };
}

export function fullDocumentationOf(el: XNode): string | undefined {
  const ann = xsChildren(el, 'annotation')[0];
  if (!ann) {
    return undefined;
  }
  const parts: string[] = [];
  for (const doc of xsChildren(ann, 'documentation')) {
    const text = doc.children
      .filter((c) => c.kind === 'text')
      .map((c) => c.value)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (text !== '') {
      const lang = doc.attributes.find((a) => a.qname === 'xml:lang')?.value;
      parts.push(lang !== undefined && lang !== '' ? `[${lang}] ${text}` : text);
    }
  }
  return parts.length === 0 ? undefined : parts.join('\n\n');
}
