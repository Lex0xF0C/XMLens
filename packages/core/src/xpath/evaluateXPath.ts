import type { Diagnostic } from '../index';
import { checkWellFormedness } from '../wellFormedness';
import { buildXmlTree, stringValue, type XNode, type XNodeKind } from './xmlTree';
import { evaluateParsed, isNodeSet, numberToString, type XValue } from './xpath1Eval';
import type { XPathKeyDefinition } from './keyIndex';
import { XPathError, type XPathErrorCode } from './xpath1Parser';

export type { XPathErrorCode };

export type { XPathKeyDefinition } from './keyIndex';

export interface XPathEvalOptions {
  /** Prefix → namespace URI bindings. They override prefixes declared on the root element. */
  readonly namespaces?: Readonly<Record<string, string>>;
  /**
   * Optional scalar variable bindings (`$name` for unprefixed NCNames).
   * Node-set variables are supported only via `evaluateParsed`.
   */
  readonly variables?: Readonly<Record<string, string | number | boolean>>;
  /**
   * Optional XSLT 1.0 §12.2 key definitions (`name`, `match`, `use`) enabling `key(name, object)`.
   * Key names must be unprefixed NCNames; omitting this leaves `key()` unavailable.
   */
  readonly keys?: readonly XPathKeyDefinition[];
  /** Maximum number of result nodes returned (default 2,000). `total` still reports the full count. */
  readonly maxResults?: number;
  /** Maximum number of data-model nodes built (default 1,000,000). */
  readonly maxNodes?: number;
  /** Maximum evaluator operations (default 20,000,000). */
  readonly maxOps?: number;
  /** Cooperative wall-clock budget in milliseconds (default 5,000). */
  readonly timeoutMs?: number;
  readonly assumedEncoding?: string;
}

export interface XPathResultNode {
  readonly kind: Exclude<XNodeKind, 'document'> | 'document';
  /** Qualified name, PI target, or namespace prefix; empty for text/comment/document. */
  readonly name: string;
  /** Preview of the string-value (at most 200 characters). */
  readonly preview: string;
  /** UTF-16 source span; for attributes the `name="value"` span, for text the merged run. */
  readonly startOffset: number;
  readonly endOffset: number;
  /** Positional path such as `/a[1]/b[2]/@id` (prefixes as written in the source). */
  readonly path: string;
}

/** One item of an XPath 3.1 result sequence (`kind: 'sequence'`). */
export type XPathSequenceItem =
  | { readonly type: 'node'; readonly node: XPathResultNode }
  | {
      readonly type: 'atomic' | 'map' | 'array';
      /** XDM-style type label, for example `xs:integer`, `map`, or `array`. */
      readonly typeName: string;
      readonly text: string;
    };

export interface XPathRootNamespace {
  readonly prefix: string;
  readonly uri: string;
}

/** XPath 3.1 result that is neither a node-set nor a single scalar. */
export interface XPathSequenceResult {
  readonly ok: true;
  readonly kind: 'sequence';
  readonly items: readonly XPathSequenceItem[];
  readonly total: number;
  readonly truncated: boolean;
  readonly rootNamespaces: readonly XPathRootNamespace[];
}

/** Everything the XPath 3.1 engine can return (the 1.0 results plus sequences). */
export type XPath31EvalResult = XPathEvalResult | XPathSequenceResult;

export type XPathEvalResult =
  | {
      readonly ok: true;
      readonly kind: 'nodeset';
      readonly nodes: readonly XPathResultNode[];
      readonly total: number;
      readonly truncated: boolean;
      readonly rootNamespaces: readonly XPathRootNamespace[];
    }
  | {
      readonly ok: true;
      readonly kind: 'number' | 'string' | 'boolean';
      readonly value: number | string | boolean;
      /** XPath string conversion of the value. */
      readonly text: string;
      readonly rootNamespaces: readonly XPathRootNamespace[];
    }
  | { readonly ok: false; readonly reason: 'empty-document' }
  | {
      readonly ok: false;
      readonly reason: 'not-well-formed';
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly ok: false;
      readonly reason: 'error';
      readonly code: XPathErrorCode | 'XPATH_EMPTY';
      /** English engine message; show in a detail area only. */
      readonly detail: string;
      /** 0-based UTF-16 offset in the expression, when known. */
      readonly position?: number;
    };

const DEFAULT_MAX_RESULTS = 2000;
const DEFAULT_MAX_NODES = 1_000_000;
const DEFAULT_MAX_OPS = 20_000_000;
const DEFAULT_TIMEOUT_MS = 5000;
const PREVIEW_CHARS = 200;

function preview(node: XNode): string {
  const full = stringValue(node);
  const flat = full.length > PREVIEW_CHARS * 2 ? full.slice(0, PREVIEW_CHARS * 2) : full;
  const norm = flat.replace(/\s+/g, ' ').trim();
  return norm.length > PREVIEW_CHARS ? `${norm.slice(0, PREVIEW_CHARS)}…` : norm;
}

class PathBuilder {
  private readonly indexCache = new Map<XNode, Map<XNode, number>>();

  private indexIn(parent: XNode, node: XNode): number {
    let m = this.indexCache.get(parent);
    if (!m) {
      m = new Map();
      const counters = new Map<string, number>();
      for (const c of parent.children) {
        const key =
          c.kind === 'element' ? `e:${c.qname}` : c.kind === 'pi' ? `p:${c.qname}` : c.kind;
        const n = (counters.get(key) ?? 0) + 1;
        counters.set(key, n);
        m.set(c, n);
      }
      this.indexCache.set(parent, m);
    }
    return m.get(node) ?? 1;
  }

  build(node: XNode): string {
    if (node.kind === 'document') {
      return '/';
    }
    const segs: string[] = [];
    for (let n: XNode | null = node; n && n.kind !== 'document'; n = n.parent) {
      const parent = n.parent;
      switch (n.kind) {
        case 'element':
          segs.push(`${n.qname}[${parent ? this.indexIn(parent, n) : 1}]`);
          break;
        case 'attribute':
          segs.push(`@${n.qname}`);
          break;
        case 'namespace':
          segs.push(`namespace::${n.qname === '' ? '*' : n.qname}`);
          break;
        case 'text':
          segs.push(`text()[${parent ? this.indexIn(parent, n) : 1}]`);
          break;
        case 'comment':
          segs.push(`comment()[${parent ? this.indexIn(parent, n) : 1}]`);
          break;
        default:
          segs.push(
            `processing-instruction('${n.qname}')[${parent ? this.indexIn(parent, n) : 1}]`,
          );
      }
    }
    return `/${segs.reverse().join('/')}`;
  }
}

/** Parsed document plus namespace bindings shared by the 1.0 evaluator and the 3.1 adapter. */
export type PreparedXPathDocument =
  | {
      readonly ok: true;
      readonly tree: ReturnType<typeof buildXmlTree>;
      readonly bindings: ReadonlyMap<string, string>;
      readonly rootNamespaces: readonly XPathRootNamespace[];
    }
  | Extract<XPathEvalResult, { readonly ok: false }>;

/**
 * Well-formedness check, data-model construction, and namespace bindings (root-declared prefixes,
 * overridden by `options.namespaces`). Shared so every XPath language level sees the same tree.
 */
export function prepareXPathDocument(
  xml: string,
  expression: string,
  options?: Pick<XPathEvalOptions, 'namespaces' | 'maxNodes' | 'assumedEncoding'>,
): PreparedXPathDocument {
  if (expression.trim().length === 0) {
    return { ok: false, reason: 'error', code: 'XPATH_EMPTY', detail: 'Expression is empty' };
  }
  if (xml.trim().length === 0) {
    return { ok: false, reason: 'empty-document' };
  }
  const wf = checkWellFormedness(
    xml,
    options?.assumedEncoding !== undefined
      ? { assumedEncoding: options.assumedEncoding }
      : undefined,
  );
  if (!wf.wellFormed) {
    return { ok: false, reason: 'not-well-formed', diagnostics: wf.diagnostics };
  }

  const tree = buildXmlTree(xml, options?.maxNodes ?? DEFAULT_MAX_NODES);
  const rootEl = tree.document.children.find((c) => c.kind === 'element');
  const rootNamespaces: XPathRootNamespace[] = [];
  const bindings = new Map<string, string>([['xml', 'http://www.w3.org/XML/1998/namespace']]);
  if (rootEl) {
    for (const [prefix, uri] of rootEl.namespaces) {
      if (prefix === 'xml') {
        continue;
      }
      rootNamespaces.push({ prefix, uri });
      if (prefix !== '') {
        bindings.set(prefix, uri);
      }
    }
  }
  for (const [prefix, uri] of Object.entries(options?.namespaces ?? {})) {
    bindings.set(prefix, uri);
  }
  return { ok: true, tree, bindings, rootNamespaces };
}

/** Converts evaluator nodes into display rows (preview, source span, positional path). */
export function toXPathResultNodes(
  nodes: readonly XNode[],
  maxResults: number,
): readonly XPathResultNode[] {
  const paths = new PathBuilder();
  return nodes.slice(0, Math.max(1, maxResults)).map((n) => ({
    kind: n.kind,
    name:
      n.kind === 'element' || n.kind === 'attribute' || n.kind === 'pi' || n.kind === 'namespace'
        ? n.qname
        : '',
    preview: preview(n),
    startOffset: n.startOffset,
    endOffset: n.endOffset,
    path: paths.build(n),
  }));
}

/**
 * Evaluates an XPath 1.0 expression against the document element's document (context node = the
 * document node, as in an absolute path). Pure and DOM-free so it can run inside a Worker.
 *
 * XPath 1.0 semantics: unprefixed names match no-namespace nodes only; bind a prefix to the
 * default namespace through `options.namespaces`. DTD-declared entities are not expanded.
 */
export function evaluateXPath(
  xml: string,
  expression: string,
  options?: XPathEvalOptions,
): XPathEvalResult {
  const prepared = prepareXPathDocument(xml, expression, options);
  if (!prepared.ok) {
    return prepared;
  }
  const { tree, bindings, rootNamespaces } = prepared;
  const rawVariables = options?.variables;
  let variableMap: Map<string, XValue> | undefined;
  if (rawVariables !== undefined) {
    variableMap = new Map<string, XValue>();
    for (const key of Object.keys(rawVariables)) {
      if (!Object.hasOwn(rawVariables, key)) {
        continue;
      }
      const val = rawVariables[key];
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        variableMap.set(key, val);
      }
    }
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxNodes = options?.maxNodes ?? DEFAULT_MAX_NODES;
  try {
    const value = evaluateParsed(
      expression,
      tree.document,
      tree.document,
      bindings,
      {
        maxOps: options?.maxOps ?? DEFAULT_MAX_OPS,
        deadline: Date.now() + timeoutMs,
        maxNodes,
      },
      variableMap,
      options?.keys,
    );
    if (isNodeSet(value)) {
      const maxResults = Math.max(1, options?.maxResults ?? DEFAULT_MAX_RESULTS);
      const paths = new PathBuilder();
      const nodes: XPathResultNode[] = value.slice(0, maxResults).map((n) => ({
        kind: n.kind,
        name:
          n.kind === 'element' ||
          n.kind === 'attribute' ||
          n.kind === 'pi' ||
          n.kind === 'namespace'
            ? n.qname
            : '',
        preview: preview(n),
        startOffset: n.startOffset,
        endOffset: n.endOffset,
        path: paths.build(n),
      }));
      return {
        ok: true,
        kind: 'nodeset',
        nodes,
        total: value.length,
        truncated: value.length > maxResults,
        rootNamespaces,
      };
    }
    if (typeof value === 'number') {
      return { ok: true, kind: 'number', value, text: numberToString(value), rootNamespaces };
    }
    if (typeof value === 'boolean') {
      return { ok: true, kind: 'boolean', value, text: value ? 'true' : 'false', rootNamespaces };
    }
    return { ok: true, kind: 'string', value, text: value, rootNamespaces };
  } catch (e) {
    if (e instanceof XPathError) {
      return {
        ok: false,
        reason: 'error',
        code: e.code,
        detail: e.message,
        ...(e.position !== undefined ? { position: e.position } : {}),
      };
    }
    if (e instanceof RangeError) {
      return { ok: false, reason: 'error', code: 'XPATH_LIMIT', detail: e.message };
    }
    throw e;
  }
}
