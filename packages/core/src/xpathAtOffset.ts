import { findOutlineNodeAtOffset, type OutlineNode } from './outline';
import { checkWellFormedness } from './wellFormedness';
import { parseStartTagNamespaces, tokenizeXmlForFormat } from './xmlTokenizer';

export interface XPathSegment {
  /** Qualified name as written in the start tag (e.g. `akn:article` or `body`). */
  readonly qname: string;
  /** Local name without namespace prefix. */
  readonly localName: string;
  /** Resolved XML namespace URI, or `''` when no namespace applies. */
  readonly namespaceURI: string;
  /** 1-based position among siblings sharing the same expanded `(namespaceURI, localName)` name. */
  readonly index: number;
  /** Total sibling count sharing the same expanded `(namespaceURI, localName)` name. */
  readonly siblingCount: number;
  /** Inclusive UTF-16 start offset of the element in the XML source (`<` of start/empty tag). */
  readonly start: number;
  /** Exclusive UTF-16 end offset of the element in the XML source (after `>` of end/empty tag). */
  readonly end: number;
}

export type XPathFailureReason = 'empty' | 'not-well-formed' | 'internal-error';

export interface XPathSuccessResult {
  readonly ok: true;
  readonly segments: readonly XPathSegment[];
  readonly xpath: string;
  readonly breadcrumb: string;
}

export type XPathFromOutlineResult = XPathSuccessResult;

export type XPathAtOffsetResult =
  | XPathSuccessResult
  | {
      readonly ok: false;
      readonly reason: XPathFailureReason;
    };

const EMPTY_XPATH_RESULT: XPathFromOutlineResult = {
  ok: true,
  segments: [],
  xpath: '',
  breadcrumb: '',
};

const EMPTY_NAMESPACES: ReadonlyMap<string, string> = new Map();
const EMPTY_CHILD_COUNTS = new Map<string, number>();

interface ElementFrame {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly index: number;
  readonly start: number;
  readonly namespaces: ReadonlyMap<string, string>;
  readonly expandedKey: string;
  readonly childCounts: Map<string, number>;
  readonly parentChildCounts: Map<string, number>;
  end: number;
}

function clampOffset(offset: number, length: number): number {
  if (Number.isNaN(offset) || offset <= 0) {
    return 0;
  }
  if (!Number.isFinite(offset) || offset >= length) {
    return length;
  }
  return Math.floor(offset);
}

/**
 * Resolves the element ancestor path, namespace-agnostic XPath 3.1 `Q{uri}local[n]` path,
 * and display breadcrumb at a given UTF-16 code-unit `offset` in `xml`.
 *
 * Boundary rule: an element spanning `[start, end)` contains `offset` strictly inside
 * `(start, end)` (`start < offset && offset < end`). Thus a cursor positioned immediately before
 * `<tag` (`offset === start`) or immediately after `>` of `</tag>` / `<tag/>` (`offset === end`)
 * belongs to the parent element (or outside root if at document boundaries), whereas cursors inside
 * `<tag>`, `<tag/>`, `</tag>`, and between `>` and `<` (including `<a>|</a>`) resolve to that element.
 *
 * Pure TypeScript (DOM-free), iterative explicit stack (safe at 5,000+ levels), and never throws.
 */
export function getXPathAtOffset(xml: string, offset: number): XPathAtOffsetResult {
  try {
    if (xml.trim().length === 0) {
      return { ok: false, reason: 'empty' };
    }

    const wf = checkWellFormedness(xml);
    if (!wf.wellFormed) {
      return { ok: false, reason: 'not-well-formed' };
    }

    const clampedOffset = clampOffset(offset, xml.length);
    const tokens = tokenizeXmlForFormat(xml);

    const rootChildCounts = new Map<string, number>();
    const stack: ElementFrame[] = [];
    let matchedFrames: ElementFrame[] | null = null;
    let runningOffset = 0;

    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (!token) {
        continue;
      }
      const tokenStart = runningOffset;
      const tokenEnd = tokenStart + token.raw.length;
      runningOffset = tokenEnd;

      if (token.kind === 'openTag') {
        const parent = stack[stack.length - 1];
        const parentChildCounts = parent ? parent.childCounts : rootChildCounts;
        const parentNamespaces = parent ? parent.namespaces : EMPTY_NAMESPACES;
        const parsed = parseStartTagNamespaces(token.raw, parentNamespaces);
        const expandedKey = `${parsed.namespaceURI}\0${parsed.localName}`;
        const index = (parentChildCounts.get(expandedKey) ?? 0) + 1;
        parentChildCounts.set(expandedKey, index);

        stack.push({
          qname: parsed.qname,
          localName: parsed.localName,
          namespaceURI: parsed.namespaceURI,
          index,
          start: tokenStart,
          namespaces: parsed.namespaces,
          expandedKey,
          childCounts: new Map(),
          parentChildCounts,
          end: -1,
        });
      } else if (token.kind === 'selfClosingTag') {
        const parent = stack[stack.length - 1];
        const parentChildCounts = parent ? parent.childCounts : rootChildCounts;
        const parentNamespaces = parent ? parent.namespaces : EMPTY_NAMESPACES;
        const parsed = parseStartTagNamespaces(token.raw, parentNamespaces);
        const expandedKey = `${parsed.namespaceURI}\0${parsed.localName}`;
        const index = (parentChildCounts.get(expandedKey) ?? 0) + 1;
        parentChildCounts.set(expandedKey, index);

        if (matchedFrames === null && tokenStart < clampedOffset && clampedOffset < tokenEnd) {
          const selfFrame: ElementFrame = {
            qname: parsed.qname,
            localName: parsed.localName,
            namespaceURI: parsed.namespaceURI,
            index,
            start: tokenStart,
            namespaces: parsed.namespaces,
            expandedKey,
            childCounts: EMPTY_CHILD_COUNTS,
            parentChildCounts,
            end: tokenEnd,
          };
          matchedFrames = [...stack, selfFrame];
        }
      } else if (token.kind === 'closeTag') {
        const popped = stack.pop();
        if (popped) {
          popped.end = tokenEnd;
          if (
            matchedFrames === null &&
            popped.start < clampedOffset &&
            clampedOffset < popped.end
          ) {
            matchedFrames = [...stack, popped];
          }
        }
      }
    }

    if (matchedFrames === null || matchedFrames.length === 0) {
      return {
        ok: true,
        segments: [],
        xpath: '',
        breadcrumb: '',
      };
    }

    const segments: XPathSegment[] = matchedFrames.map((frame) => ({
      qname: frame.qname,
      localName: frame.localName,
      namespaceURI: frame.namespaceURI,
      index: frame.index,
      siblingCount: frame.parentChildCounts.get(frame.expandedKey) ?? frame.index,
      start: frame.start,
      end: frame.end,
    }));

    return buildXPathSuccessResult(segments);
  } catch {
    return { ok: false, reason: 'internal-error' };
  }
}

function buildXPathSuccessResult(segments: readonly XPathSegment[]): XPathFromOutlineResult {
  if (segments.length === 0) {
    return EMPTY_XPATH_RESULT;
  }

  const xpath = segments
    .map((seg) => `/Q{${seg.namespaceURI}}${seg.localName}[${seg.index}]`)
    .join('');

  const breadcrumb = segments
    .map((seg) => (seg.siblingCount > 1 ? `${seg.qname}[${seg.index}]` : seg.qname))
    .join(' › ');

  return {
    ok: true,
    segments,
    xpath,
    breadcrumb,
  };
}

function findNextIndexAtOrAfterOffset(
  nodes: readonly OutlineNode[],
  currentIdx: number,
  minStartOffset: number,
): number {
  const len = nodes.length;
  const next1 = currentIdx + 1;
  if (next1 >= len) {
    return len;
  }
  const n1 = nodes[next1];
  if (!n1 || n1.startOffset >= minStartOffset) {
    return next1;
  }

  const next2 = currentIdx + 2;
  if (next2 >= len) {
    return len;
  }
  const n2 = nodes[next2];
  if (!n2 || n2.startOffset >= minStartOffset) {
    return next2;
  }

  // Exponential galloping followed by binary search skips entire sibling subtrees in O(log subtree).
  let prev = next2;
  let step = 2;
  while (next2 + step < len) {
    const candidate = nodes[next2 + step];
    if (!candidate || candidate.startOffset >= minStartOffset) {
      break;
    }
    prev = next2 + step;
    step *= 2;
  }

  let lo = prev + 1;
  let hi = Math.min(len - 1, next2 + step);
  let found = len;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const midNode = nodes[mid];
    if (midNode && midNode.startOffset >= minStartOffset) {
      found = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return found;
}

function countExpandedNameSiblings(
  nodes: readonly OutlineNode[],
  target: OutlineNode,
  parentNode: OutlineNode | undefined,
): { readonly index: number; readonly siblingCount: number } {
  const targetParentId = target.parentId;
  const parentEndOffset = parentNode ? parentNode.endOffset : Number.POSITIVE_INFINITY;
  const parentDepth = parentNode ? parentNode.depth : 0;

  let cursor = parentNode ? parentNode.id + 1 : 0;
  // Guard when nodes[parentNode.id] is not aligned to array index in custom inputs.
  if (parentNode && nodes[parentNode.id] !== parentNode) {
    const actualParentIdx = nodes.indexOf(parentNode);
    cursor = actualParentIdx >= 0 ? actualParentIdx + 1 : 0;
  }

  let siblingCount = 0;
  let matchedIndex = 0;

  while (cursor < nodes.length) {
    const candidate = nodes[cursor];
    if (!candidate) {
      break;
    }
    if (candidate.startOffset >= parentEndOffset) {
      break;
    }
    if (parentNode && candidate.depth <= parentDepth) {
      break;
    }

    if (
      candidate.parentId === targetParentId &&
      candidate.namespaceURI === target.namespaceURI &&
      candidate.localName === target.localName
    ) {
      siblingCount += 1;
      if (candidate.id === target.id) {
        matchedIndex = siblingCount;
      }
    }

    const nextCursor = findNextIndexAtOrAfterOffset(nodes, cursor, candidate.endOffset);
    cursor = nextCursor > cursor ? nextCursor : cursor + 1;
  }

  if (siblingCount === 0) {
    return { index: 1, siblingCount: 1 };
  }
  return {
    index: matchedIndex > 0 ? matchedIndex : 1,
    siblingCount,
  };
}

/**
 * Resolves the ancestor path, namespace-agnostic XPath 3.1 `Q{uri}local[n]` path,
 * and display breadcrumb at a given UTF-16 code-unit `offset` using prebuilt
 * `OutlineNode[]` without re-parsing XML or calling `checkWellFormedness`.
 *
 * Pure TypeScript (DOM-free), iterative (5,000+ levels safe), matches `getXPathAtOffset`
 * boundary (`start < offset < end`) and offset-clamping semantics, and never throws.
 */
export function getXPathFromOutline(
  nodes: readonly OutlineNode[],
  offset: number,
): XPathFromOutlineResult {
  if (nodes.length === 0 || Number.isNaN(offset) || offset <= 0 || !Number.isFinite(offset)) {
    return EMPTY_XPATH_RESULT;
  }

  const clampedOffset = Math.floor(offset);
  const matched = findOutlineNodeAtOffset(nodes, clampedOffset);
  if (!matched) {
    return EMPTY_XPATH_RESULT;
  }

  const hasDirectIdIndex =
    nodes[matched.id] === matched && (nodes[0] === undefined || nodes[0].id === 0);
  let idLookup: Map<number, OutlineNode> | null = null;
  const resolveNodeById = (id: number): OutlineNode | undefined => {
    if (hasDirectIdIndex) {
      const candidate = nodes[id];
      if (candidate && candidate.id === id) {
        return candidate;
      }
    }
    if (!idLookup) {
      idLookup = new Map<number, OutlineNode>();
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (node) {
          idLookup.set(node.id, node);
        }
      }
    }
    return idLookup.get(id);
  };

  const ancestorsReversed: OutlineNode[] = [];
  let current: OutlineNode | undefined = matched;
  let steps = 0;
  while (current !== undefined && steps < nodes.length) {
    ancestorsReversed.push(current);
    steps += 1;
    const pid: number | null = current.parentId;
    if (pid === null || pid === current.id) {
      break;
    }
    current = resolveNodeById(pid);
  }

  ancestorsReversed.reverse();

  const segments: XPathSegment[] = new Array<XPathSegment>(ancestorsReversed.length);
  for (let i = 0; i < ancestorsReversed.length; i += 1) {
    const node = ancestorsReversed[i];
    if (!node) {
      continue;
    }
    const parentNode = node.parentId !== null ? resolveNodeById(node.parentId) : undefined;
    const { index, siblingCount } = countExpandedNameSiblings(nodes, node, parentNode);
    segments[i] = {
      qname: node.qname,
      localName: node.localName,
      namespaceURI: node.namespaceURI,
      index,
      siblingCount,
      start: node.startOffset,
      end: node.endOffset,
    };
  }

  return buildXPathSuccessResult(segments);
}
