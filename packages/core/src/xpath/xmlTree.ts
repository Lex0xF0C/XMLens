import { isXmlWhitespaceChar, tokenizeXmlForFormat } from '../xmlTokenizer';

/**
 * Minimal XPath data model (XDM 1.0 style) over a well-formed XML string. Every node keeps its
 * UTF-16 source span so evaluation results can be mapped back to the editor.
 * Internal to `@xmlens/core`'s XPath engine.
 */
export type XNodeKind =
  'document' | 'element' | 'attribute' | 'text' | 'comment' | 'pi' | 'namespace';

export interface XNode {
  readonly kind: XNodeKind;
  /** Qualified name (`element`, `attribute`), PI target, or namespace prefix. Empty otherwise. */
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  /** Text/comment/PI data, attribute value, or namespace URI. Empty for element/document. */
  readonly value: string;
  readonly parent: XNode | null;
  readonly children: XNode[];
  readonly attributes: XNode[];
  /** In-scope namespaces (elements only). */
  readonly namespaces: ReadonlyMap<string, string>;
  /** Document order key (fractional for namespace nodes). */
  readonly order: number;
  readonly startOffset: number;
  readonly endOffset: number;
  /** Cached string-value for elements/documents. */
  stringValueCache: string | undefined;
  namespaceNodes: XNode[] | undefined;
}

export interface XmlTree {
  readonly document: XNode;
  readonly nodeCount: number;
  readonly truncated: boolean;
}

const XML_NAMESPACE_URI = 'http://www.w3.org/XML/1998/namespace';

const EMPTY_NS: ReadonlyMap<string, string> = new Map<string, string>([['xml', XML_NAMESPACE_URI]]);

export function decodeEntities(raw: string): string {
  if (!raw.includes('&')) {
    return raw;
  }
  return raw.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (match, ref: string) => {
    switch (ref) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const cp = ref.startsWith('#x')
          ? Number.parseInt(ref.slice(2), 16)
          : Number.parseInt(ref.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
      }
    }
  });
}

function makeNode(partial: {
  kind: XNodeKind;
  qname?: string;
  localName?: string;
  namespaceURI?: string;
  value?: string;
  parent: XNode | null;
  namespaces?: ReadonlyMap<string, string>;
  order: number;
  startOffset: number;
  endOffset: number;
}): XNode {
  return {
    kind: partial.kind,
    qname: partial.qname ?? '',
    localName: partial.localName ?? '',
    namespaceURI: partial.namespaceURI ?? '',
    value: partial.value ?? '',
    parent: partial.parent,
    children: [],
    attributes: [],
    namespaces: partial.namespaces ?? EMPTY_NS,
    order: partial.order,
    startOffset: partial.startOffset,
    endOffset: partial.endOffset,
    stringValueCache: undefined,
    namespaceNodes: undefined,
  };
}

interface RawAttr {
  readonly name: string;
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

function scanTag(raw: string): { qname: string; attrs: RawAttr[] } {
  let i = 1;
  const limit = raw.endsWith('/>') ? raw.length - 2 : raw.length - 1;
  const qStart = i;
  while (i < limit && !isXmlWhitespaceChar(raw.charAt(i))) {
    i += 1;
  }
  const qname = raw.slice(qStart, i);
  const attrs: RawAttr[] = [];
  while (i < limit) {
    while (i < limit && isXmlWhitespaceChar(raw.charAt(i))) {
      i += 1;
    }
    if (i >= limit) {
      break;
    }
    const nameStart = i;
    while (i < limit && !isXmlWhitespaceChar(raw.charAt(i)) && raw.charAt(i) !== '=') {
      i += 1;
    }
    const name = raw.slice(nameStart, i);
    while (i < limit && isXmlWhitespaceChar(raw.charAt(i))) {
      i += 1;
    }
    if (raw.charAt(i) !== '=') {
      continue;
    }
    i += 1;
    while (i < limit && isXmlWhitespaceChar(raw.charAt(i))) {
      i += 1;
    }
    const quote = raw.charAt(i);
    if (quote !== '"' && quote !== "'") {
      continue;
    }
    i += 1;
    const vStart = i;
    while (i < limit && raw.charAt(i) !== quote) {
      i += 1;
    }
    const rawValue = raw.slice(vStart, i);
    if (raw.charAt(i) === quote) {
      i += 1;
    }
    attrs.push({
      name,
      value: decodeEntities(rawValue.replace(/\r\n|[\t\n\r]/g, ' ')),
      start: nameStart,
      end: i,
    });
  }
  return { qname, attrs };
}

function splitQName(qname: string): { prefix: string; local: string } {
  const idx = qname.indexOf(':');
  return idx < 0
    ? { prefix: '', local: qname }
    : { prefix: qname.slice(0, idx), local: qname.slice(idx + 1) };
}

/**
 * Builds an XPath data model from **well-formed** XML text (callers check well-formedness first).
 * Adjacent text and CDATA are merged into one text node. DTD-declared entities are not expanded
 * (references stay as written) because external/internal entities are never resolved.
 * Iterative; never throws. Stops adding nodes after `maxNodes` and sets `truncated`.
 */
export function buildXmlTree(xml: string, maxNodes: number): XmlTree {
  const tokens = tokenizeXmlForFormat(xml);
  let order = 1;
  let count = 0;
  let truncated = false;
  const document = makeNode({
    kind: 'document',
    parent: null,
    order: 0,
    startOffset: 0,
    endOffset: xml.length,
  });
  const stack: XNode[] = [document];
  let offset = 0;
  let pendingText: { start: number; end: number; value: string } | null = null;

  const top = (): XNode => stack[stack.length - 1] ?? document;

  const flushText = (): void => {
    if (!pendingText) {
      return;
    }
    const parent = top();
    // Text outside the root element is whitespace only and not part of the XDM.
    if (parent !== document && count < maxNodes) {
      parent.children.push(
        makeNode({
          kind: 'text',
          value: pendingText.value,
          parent,
          order: order++,
          startOffset: pendingText.start,
          endOffset: pendingText.end,
        }),
      );
      count += 1;
    } else if (parent !== document) {
      truncated = true;
    }
    pendingText = null;
  };

  const openElement = (raw: string, start: number, end: number, selfClosing: boolean): void => {
    flushText();
    if (count >= maxNodes) {
      truncated = true;
      if (!selfClosing) {
        // Keep stack balanced for the matching close tag by pushing a detached placeholder.
        stack.push(
          makeNode({
            kind: 'element',
            parent: null,
            order: order++,
            startOffset: start,
            endOffset: end,
          }),
        );
      }
      return;
    }
    const parent = top();
    const { qname, attrs } = scanTag(raw);
    let namespaces = parent.kind === 'element' ? parent.namespaces : EMPTY_NS;
    let own: Map<string, string> | null = null;
    for (const a of attrs) {
      if (a.name === 'xmlns') {
        own ??= new Map(namespaces);
        own.set('', a.value);
      } else if (a.name.startsWith('xmlns:') && a.name.length > 6) {
        own ??= new Map(namespaces);
        own.set(a.name.slice(6), a.value);
      }
    }
    if (own) {
      namespaces = own;
    }
    const { prefix, local } = splitQName(qname);
    const nsUri =
      prefix === ''
        ? (namespaces.get('') ?? '')
        : prefix === 'xml'
          ? XML_NAMESPACE_URI
          : (namespaces.get(prefix) ?? '');
    const el = makeNode({
      kind: 'element',
      qname,
      localName: local,
      namespaceURI: nsUri,
      parent,
      namespaces,
      order: order++,
      startOffset: start,
      endOffset: end,
    });
    count += 1;
    parent.children.push(el);
    for (const a of attrs) {
      if (a.name === 'xmlns' || a.name.startsWith('xmlns:')) {
        continue;
      }
      const ap = splitQName(a.name);
      const aUri =
        ap.prefix === ''
          ? ''
          : ap.prefix === 'xml'
            ? XML_NAMESPACE_URI
            : (namespaces.get(ap.prefix) ?? '');
      el.attributes.push(
        makeNode({
          kind: 'attribute',
          qname: a.name,
          localName: ap.local,
          namespaceURI: aUri,
          value: a.value,
          parent: el,
          order: order++,
          startOffset: start + a.start,
          endOffset: start + a.end,
        }),
      );
      count += 1;
    }
    if (!selfClosing) {
      stack.push(el);
    }
  };

  for (const token of tokens) {
    const start = offset;
    const end = start + token.raw.length;
    offset = end;
    switch (token.kind) {
      case 'openTag':
        openElement(token.raw, start, end, false);
        break;
      case 'selfClosingTag':
        openElement(token.raw, start, end, true);
        break;
      case 'closeTag': {
        flushText();
        const el = stack.length > 1 ? stack.pop() : undefined;
        if (el) {
          // `endOffset` is readonly in the public shape but set once here during construction.
          (el as { endOffset: number }).endOffset = end;
        }
        break;
      }
      case 'text': {
        const value = decodeEntities(token.raw);
        if (pendingText) {
          pendingText = { start: pendingText.start, end, value: pendingText.value + value };
        } else {
          pendingText = { start, end, value };
        }
        break;
      }
      case 'cdata': {
        const value = token.raw.slice(9, token.raw.length - 3);
        if (pendingText) {
          pendingText = { start: pendingText.start, end, value: pendingText.value + value };
        } else {
          pendingText = { start, end, value };
        }
        break;
      }
      case 'comment': {
        flushText();
        if (count < maxNodes) {
          const parent = top();
          parent.children.push(
            makeNode({
              kind: 'comment',
              value: token.raw.slice(4, token.raw.length - 3),
              parent,
              order: order++,
              startOffset: start,
              endOffset: end,
            }),
          );
          count += 1;
        } else {
          truncated = true;
        }
        break;
      }
      case 'pi': {
        flushText();
        if (count < maxNodes) {
          const body = token.raw.slice(2, token.raw.length - 2);
          const m = /^([^\s]+)\s*([\s\S]*)$/.exec(body);
          const parent = top();
          parent.children.push(
            makeNode({
              kind: 'pi',
              qname: m?.[1] ?? '',
              localName: m?.[1] ?? '',
              value: m?.[2] ?? '',
              parent,
              order: order++,
              startOffset: start,
              endOffset: end,
            }),
          );
          count += 1;
        } else {
          truncated = true;
        }
        break;
      }
      default:
        break;
    }
  }
  flushText();
  return { document, nodeCount: count, truncated };
}

/** XPath string-value of a node. */
export function stringValue(node: XNode): string {
  if (node.kind !== 'element' && node.kind !== 'document') {
    return node.value;
  }
  if (node.stringValueCache !== undefined) {
    return node.stringValueCache;
  }
  const parts: string[] = [];
  const stack: XNode[] = [node];
  while (stack.length > 0) {
    const n = stack.pop();
    if (!n) {
      break;
    }
    if (n.kind === 'text') {
      parts.push(n.value);
    } else if (n.kind === 'element' || n.kind === 'document') {
      for (let i = n.children.length - 1; i >= 0; i -= 1) {
        const c = n.children[i];
        if (c) {
          stack.push(c);
        }
      }
    }
  }
  node.stringValueCache = parts.join('');
  return node.stringValueCache;
}

/** Namespace nodes of an element (lazily created, cached). */
export function namespaceNodesOf(el: XNode): XNode[] {
  if (el.namespaceNodes) {
    return el.namespaceNodes;
  }
  const nodes: XNode[] = [];
  let i = 0;
  for (const [prefix, uri] of el.namespaces) {
    if (prefix === '' && uri === '') {
      continue;
    }
    i += 1;
    nodes.push(
      makeNode({
        kind: 'namespace',
        qname: prefix,
        localName: prefix,
        value: uri,
        parent: el,
        order: el.order + i / (el.namespaces.size + 2) / 2,
        startOffset: el.startOffset,
        endOffset: el.endOffset,
      }),
    );
  }
  el.namespaceNodes = nodes;
  return nodes;
}
