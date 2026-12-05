import {
  prepareXPathDocument,
  toXPathResultNodes,
  type XNode,
  type XPathEvalOptions,
  type XPathErrorCode,
  type XPath31EvalResult,
  type XPathSequenceItem,
} from '@xmlens/core';
import { evaluateXPath as fontoEvaluate, type IDomFacade } from 'fontoxpath';

/**
 * XPath 3.1 through `fontoxpath` (`ADR-0025`) over XMLens' own data model. The library only needs
 * DOM-shaped nodes, so each `XNode` is wrapped lazily in a read-only adapter; no DOM exists in a
 * Worker and none is created. Results map back to `XNode`s, which keep their source spans.
 */

const NODE_TYPE = { element: 1, attribute: 2, text: 3, pi: 7, comment: 8, document: 9 } as const;

class AdapterNode {
  constructor(
    readonly xnode: XNode,
    private readonly wrap: (n: XNode) => AdapterNode,
  ) {}
  get nodeType(): number {
    const k = this.xnode.kind;
    return k === 'namespace' ? NODE_TYPE.attribute : NODE_TYPE[k];
  }
  get nodeName(): string {
    switch (this.xnode.kind) {
      case 'document':
        return '#document';
      case 'text':
        return '#text';
      case 'comment':
        return '#comment';
      default:
        return this.xnode.qname;
    }
  }
  get localName(): string | null {
    return this.xnode.kind === 'element' || this.xnode.kind === 'attribute'
      ? this.xnode.localName
      : null;
  }
  get namespaceURI(): string | null {
    return this.xnode.namespaceURI === '' ? null : this.xnode.namespaceURI;
  }
  get prefix(): string | null {
    const q = this.xnode.qname;
    const i = q.indexOf(':');
    return (this.xnode.kind === 'element' || this.xnode.kind === 'attribute') && i > 0
      ? q.slice(0, i)
      : null;
  }
  get data(): string {
    return this.xnode.value;
  }
  get nodeValue(): string {
    return this.xnode.value;
  }
  get target(): string {
    return this.xnode.qname;
  }
  get parentNode(): AdapterNode | null {
    return this.xnode.parent ? this.wrap(this.xnode.parent) : null;
  }
  get ownerElement(): AdapterNode | null {
    return this.parentNode;
  }
  get childNodes(): AdapterNode[] {
    return this.xnode.children.map(this.wrap);
  }
  get attributes(): AdapterNode[] {
    return this.xnode.attributes.map(this.wrap);
  }
}

function createFacade(wrap: (n: XNode) => AdapterNode): IDomFacade {
  const x = (n: unknown): XNode => (n as AdapterNode).xnode;
  const siblings = (n: unknown): readonly XNode[] => x(n).parent?.children ?? [];
  const step = (n: unknown, delta: number): AdapterNode | null => {
    const list = siblings(n);
    const i = list.indexOf(x(n));
    const target = i < 0 ? undefined : list[i + delta];
    return target ? wrap(target) : null;
  };
  const facade = {
    getAllAttributes: (n: unknown) => x(n).attributes.map(wrap),
    getAttribute: (n: unknown, name: string) =>
      x(n).attributes.find((a) => a.qname === name)?.value ?? null,
    getChildNodes: (n: unknown) => x(n).children.map(wrap),
    getData: (n: unknown) => x(n).value,
    getFirstChild: (n: unknown) => {
      const c = x(n).children[0];
      return c ? wrap(c) : null;
    },
    getLastChild: (n: unknown) => {
      const c = x(n).children[x(n).children.length - 1];
      return c ? wrap(c) : null;
    },
    getNextSibling: (n: unknown) => step(n, 1),
    getParentNode: (n: unknown) => (x(n).parent ? wrap(x(n).parent as XNode) : null),
    getPreviousSibling: (n: unknown) => step(n, -1),
  };
  return facade as unknown as IDomFacade;
}

export interface XPath31Options extends Pick<
  XPathEvalOptions,
  'namespaces' | 'maxResults' | 'maxNodes' | 'assumedEncoding'
> {
  readonly variables?: Readonly<Record<string, string | number | boolean>>;
}

function isAdapterNode(value: unknown): value is AdapterNode {
  return value instanceof AdapterNode;
}

function describeAtomic(value: unknown): XPathSequenceItem {
  if (Array.isArray(value)) {
    return { type: 'array', typeName: 'array', text: JSON.stringify(value, jsonReplacer) };
  }
  if (typeof value === 'object' && value !== null) {
    return { type: 'map', typeName: 'map', text: JSON.stringify(value, jsonReplacer) };
  }
  if (typeof value === 'number') {
    return { type: 'atomic', typeName: 'xs:double', text: numberText(value) };
  }
  if (typeof value === 'boolean') {
    return { type: 'atomic', typeName: 'xs:boolean', text: String(value) };
  }
  return { type: 'atomic', typeName: 'xs:string', text: String(value) };
}

function numberText(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n > 0 ? 'INF' : '-INF';
  return String(n);
}

function jsonReplacer(_key: string, value: unknown): unknown {
  return isAdapterNode(value) ? `<${value.nodeName}>` : value;
}

function errorCodeFor(message: string): XPathErrorCode {
  const w3c = /(XP[A-Z]{2}\d{4}|FO[A-Z]{2}\d{4})/.exec(message)?.[1] ?? '';
  switch (w3c) {
    case 'XPST0003':
      return 'XPATH_SYNTAX';
    case 'XPST0081':
      return 'XPATH_UNBOUND_PREFIX';
    case 'XPST0008':
      return 'XPATH_UNDEFINED_VARIABLE';
    case 'XPST0017':
      return /arity|number of arguments/i.test(message) ? 'XPATH_ARITY' : 'XPATH_UNKNOWN_FUNCTION';
    default:
      return 'XPATH_EVAL';
  }
}

/** Evaluates `expression` as XPath 3.1 against the document. Never throws. */
export function evaluateXPath31(
  xml: string,
  expression: string,
  options?: XPath31Options,
): XPath31EvalResult {
  const prepared = prepareXPathDocument(xml, expression, options);
  if (!prepared.ok) {
    return prepared;
  }
  const { tree, bindings, rootNamespaces } = prepared;
  const cache = new Map<XNode, AdapterNode>();
  const wrap = (n: XNode): AdapterNode => {
    let a = cache.get(n);
    if (!a) {
      a = new AdapterNode(n, wrap);
      cache.set(n, a);
    }
    return a;
  };
  try {
    const values = fontoEvaluate(
      expression,
      wrap(tree.document) as unknown as Node,
      createFacade(wrap),
      { ...(options?.variables ?? {}) },
      fontoEvaluate.ALL_RESULTS_TYPE,
      {
        language: fontoEvaluate.XPATH_3_1_LANGUAGE,
        namespaceResolver: (prefix: string) => bindings.get(prefix) ?? null,
        nodesFactory: undefined,
      } as never,
    ) as unknown[];
    const maxResults = Math.max(1, options?.maxResults ?? 2000);
    if (values.length > 0 && values.every(isAdapterNode)) {
      const nodes = (values as AdapterNode[]).map((v) => v.xnode);
      return {
        ok: true,
        kind: 'nodeset',
        nodes: toXPathResultNodes(nodes, maxResults),
        total: nodes.length,
        truncated: nodes.length > maxResults,
        rootNamespaces,
      };
    }
    if (values.length === 0) {
      return { ok: true, kind: 'nodeset', nodes: [], total: 0, truncated: false, rootNamespaces };
    }
    if (values.length === 1) {
      const only = values[0];
      if (typeof only === 'string') {
        return { ok: true, kind: 'string', value: only, text: only, rootNamespaces };
      }
      if (typeof only === 'number') {
        return { ok: true, kind: 'number', value: only, text: numberText(only), rootNamespaces };
      }
      if (typeof only === 'boolean') {
        return { ok: true, kind: 'boolean', value: only, text: String(only), rootNamespaces };
      }
    }
    const shown = values.slice(0, maxResults);
    const items: XPathSequenceItem[] = shown.map((v) =>
      isAdapterNode(v)
        ? { type: 'node', node: toXPathResultNodes([v.xnode], 1)[0] as never }
        : describeAtomic(v),
    );
    return {
      ok: true,
      kind: 'sequence',
      items,
      total: values.length,
      truncated: values.length > maxResults,
      rootNamespaces,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // fontoxpath error messages start with the W3C error code, e.g. "XPST0003: ...".
    return { ok: false, reason: 'error', code: errorCodeFor(message), detail: message };
  }
}
