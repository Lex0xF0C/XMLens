import type { Diagnostic } from './index';
import { checkWellFormedness } from './wellFormedness';
import { parseStartTagNamespaces, tokenizeXmlForFormat } from './xmlTokenizer';

export interface OutlineOptions {
  /** Maximum number of element nodes to build before truncating (default: 500,000). */
  readonly maxNodes?: number;
  /** Encoding assumed for the decoded JavaScript string (forwarded when diagnostics are produced). */
  readonly assumedEncoding?: string;
}

export interface OutlineNode {
  /** 0-based sequential node index in document pre-order (`nodes[id] === node`). */
  readonly id: number;
  /** Parent node `id`, or `null` for the root element. */
  readonly parentId: number | null;
  /** Qualified element name as written in the start tag. */
  readonly qname: string;
  /** Local element name without namespace prefix. */
  readonly localName: string;
  /** Resolved XML namespace URI, or `''` when no namespace applies. */
  readonly namespaceURI: string;
  /** Inclusive UTF-16 start offset (`<` of start/empty tag), matching `getXPathAtOffset`. */
  readonly startOffset: number;
  /** Exclusive UTF-16 end offset (after `>` of end/empty tag), matching `getXPathAtOffset`. */
  readonly endOffset: number;
  /** Direct element children count (reflects all parsed element children up to `maxNodes`). */
  readonly childCount: number;
  /** 1-based nesting depth (`root` = 1). */
  readonly depth: number;
}

export interface XmlOutlineData {
  readonly status: 'ok';
  readonly nodes: readonly OutlineNode[];
  readonly maxDepth: number;
  readonly truncated: boolean;
}

export type XmlOutlineResult =
  | XmlOutlineData
  | { readonly status: 'empty' }
  | { readonly status: 'not-well-formed'; readonly diagnostics: readonly Diagnostic[] };

export interface OutlineNodeSpan {
  readonly nodeId: number;
  readonly startOffset: number;
  readonly endOffset: number;
}

const DEFAULT_MAX_NODES = 500_000;
const EMPTY_NAMESPACES: ReadonlyMap<string, string> = new Map();

interface MutableOutlineNode {
  readonly id: number;
  readonly parentId: number | null;
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly startOffset: number;
  endOffset: number;
  childCount: number;
  readonly depth: number;
  readonly namespaces: ReadonlyMap<string, string>;
}

function normalizeMaxNodes(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_MAX_NODES;
  }
  return Math.max(1, Math.floor(raw));
}

/**
 * Builds a flat, pre-order, index-based XML element outline iteratively using the shared
 * lossless tokenizer (`xmlTokenizer.ts`) so UTF-16 element offsets match `getXPathAtOffset`.
 *
 * Pure TypeScript (DOM-free), iterative explicit stack (`5,000+` nesting safe), and never throws.
 */
export function buildOutline(xml: string, options?: OutlineOptions): XmlOutlineResult {
  if (xml.trim().length === 0) {
    return { status: 'empty' };
  }

  const wf = checkWellFormedness(
    xml,
    options?.assumedEncoding !== undefined
      ? { assumedEncoding: options.assumedEncoding }
      : undefined,
  );
  if (!wf.wellFormed) {
    return {
      status: 'not-well-formed',
      diagnostics: wf.diagnostics,
    };
  }

  const maxNodes = normalizeMaxNodes(options?.maxNodes);
  const tokens = tokenizeXmlForFormat(xml);
  const nodes: MutableOutlineNode[] = [];
  const stack: MutableOutlineNode[] = [];

  let runningOffset = 0;
  let maxDepth = 0;
  let truncated = false;
  let ignoredDepth = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    const tokenStart = runningOffset;
    const tokenEnd = tokenStart + token.raw.length;
    runningOffset = tokenEnd;

    if (token.kind === 'openTag') {
      if (truncated || nodes.length >= maxNodes) {
        truncated = true;
        ignoredDepth += 1;
        continue;
      }

      const parent = stack[stack.length - 1];
      const parentNamespaces = parent ? parent.namespaces : EMPTY_NAMESPACES;
      const parsed = parseStartTagNamespaces(token.raw, parentNamespaces);
      const id = nodes.length;
      const depth = stack.length + 1;
      if (depth > maxDepth) {
        maxDepth = depth;
      }
      if (parent) {
        parent.childCount += 1;
      }

      const node: MutableOutlineNode = {
        id,
        parentId: parent ? parent.id : null,
        qname: parsed.qname,
        localName: parsed.localName,
        namespaceURI: parsed.namespaceURI,
        startOffset: tokenStart,
        endOffset: tokenEnd,
        childCount: 0,
        depth,
        namespaces: parsed.namespaces,
      };
      nodes.push(node);
      stack.push(node);
    } else if (token.kind === 'selfClosingTag') {
      if (truncated || nodes.length >= maxNodes) {
        truncated = true;
        continue;
      }

      const parent = stack[stack.length - 1];
      const parentNamespaces = parent ? parent.namespaces : EMPTY_NAMESPACES;
      const parsed = parseStartTagNamespaces(token.raw, parentNamespaces);
      const id = nodes.length;
      const depth = stack.length + 1;
      if (depth > maxDepth) {
        maxDepth = depth;
      }
      if (parent) {
        parent.childCount += 1;
      }

      nodes.push({
        id,
        parentId: parent ? parent.id : null,
        qname: parsed.qname,
        localName: parsed.localName,
        namespaceURI: parsed.namespaceURI,
        startOffset: tokenStart,
        endOffset: tokenEnd,
        childCount: 0,
        depth,
        namespaces: parsed.namespaces,
      });
    } else if (token.kind === 'closeTag') {
      if (ignoredDepth > 0) {
        ignoredDepth -= 1;
        continue;
      }
      const popped = stack.pop();
      if (popped) {
        popped.endOffset = tokenEnd;
      }
    }
  }

  const publicNodes: OutlineNode[] = nodes.map((node) => ({
    id: node.id,
    parentId: node.parentId,
    qname: node.qname,
    localName: node.localName,
    namespaceURI: node.namespaceURI,
    startOffset: node.startOffset,
    endOffset: node.endOffset,
    childCount: node.childCount,
    depth: node.depth,
  }));

  return {
    status: 'ok',
    nodes: publicNodes,
    maxDepth,
    truncated,
  };
}

/**
 * Finds the innermost outline node strictly containing UTF-16 `offset` (`startOffset < offset && offset < endOffset`),
 * matching the exact boundary semantics of `getXPathAtOffset`.
 */
export function findOutlineNodeAtOffset(
  nodes: readonly OutlineNode[],
  offset: number,
): OutlineNode | null {
  if (nodes.length === 0 || !Number.isFinite(offset)) {
    return null;
  }

  const targetOffset = Math.floor(offset);

  // `nodes` are ordered by ascending `startOffset` (document pre-order). Binary search finds
  // the last node whose `startOffset < targetOffset`.
  let lo = 0;
  let hi = nodes.length - 1;
  let upperBound = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const midNode = nodes[mid];
    if (midNode && midNode.startOffset < targetOffset) {
      upperBound = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  for (let i = upperBound; i >= 0; i -= 1) {
    const node = nodes[i];
    if (node && node.startOffset < targetOffset && targetOffset < node.endOffset) {
      return node;
    }
  }

  return null;
}

/**
 * Returns the UTF-16 source span (`[startOffset, endOffset)`) for `nodeId`, or `null` if invalid.
 */
export function getOutlineNodeSpan(
  nodes: readonly OutlineNode[],
  nodeId: number,
): OutlineNodeSpan | null {
  if (!Number.isInteger(nodeId) || nodeId < 0 || nodeId >= nodes.length) {
    return null;
  }
  const node = nodes[nodeId];
  if (!node) {
    return null;
  }
  return {
    nodeId: node.id,
    startOffset: node.startOffset,
    endOffset: node.endOffset,
  };
}
