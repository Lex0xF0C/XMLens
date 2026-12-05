import { checkWellFormedness } from '../wellFormedness';
import type { Diagnostic } from '../index';
import { buildXmlTree, type XNode } from '../xpath/xmlTree';

/**
 * Tree-aware XML diff (`docs/IMPLEMENTATION_PLAN.md` §3.4). Both inputs must be well-formed.
 * Matching is structural, not textual: attribute order, namespace prefixes, namespace
 * declarations, and (optionally) whitespace and comments never produce differences.
 */
export interface XmlDiffOptions {
  /**
   * Collapse runs of whitespace, trim text, and drop whitespace-only text nodes (default `true`).
   * Text inside an element with `xml:space="preserve"` is always compared exactly. Turn this off
   * for mixed content where whitespace is significant.
   */
  readonly ignoreWhitespace?: boolean;
  /** Ignore comments (default `true`). */
  readonly ignoreComments?: boolean;
  /** Ignore processing instructions (default `false`). */
  readonly ignoreProcessingInstructions?: boolean;
  /** Maximum number of tree nodes per document (default 500 000). */
  readonly maxNodes?: number;
  /** Maximum number of reported differences (default 1 000). */
  readonly maxDifferences?: number;
}

export type XmlDiffNodeType = 'element' | 'attribute' | 'text' | 'comment' | 'pi';
export type XmlDiffKind = 'added' | 'removed' | 'changed';

export interface XmlDiffSpan {
  readonly offset: number;
  readonly endOffset: number;
}

export interface XmlDifference {
  readonly kind: XmlDiffKind;
  readonly nodeType: XmlDiffNodeType;
  /** XPath-like location: in the left document for `removed`/`changed`, in the right one for `added`. */
  readonly path: string;
  /** Qualified name for elements, attributes, and PI targets. */
  readonly name: string;
  /** Left/right values for text, comment, PI data, and attributes. */
  readonly leftValue?: string;
  readonly rightValue?: string;
  readonly left?: XmlDiffSpan;
  readonly right?: XmlDiffSpan;
  /**
   * Offset in the left document to jump to: the node itself for `removed`/`changed`, the start of
   * the nearest matched ancestor for `added`.
   */
  readonly anchorOffset: number;
}

export type XmlDiffResult =
  | {
      readonly ok: true;
      readonly equal: boolean;
      readonly differences: readonly XmlDifference[];
      /** `true` when `maxDifferences` was reached and further differences were not collected. */
      readonly truncated: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: 'not-well-formed' | 'too-large';
      readonly side: 'left' | 'right';
      readonly diagnostics: readonly Diagnostic[];
    };

const DEFAULT_MAX_NODES = 500_000;
const DEFAULT_MAX_DIFFERENCES = 1_000;
/** Above this many cells a sibling LCS falls back to a linear greedy match (bounds time/memory). */
const MAX_LCS_CELLS = 4_000_000;
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

interface Prepared {
  readonly node: XNode;
  readonly kind: XmlDiffNodeType;
  /** Name key: `{ns}local` for elements and PIs, `#text`, `#comment`. */
  readonly nameKey: string;
  /** Normalized text value for text/comment/PI nodes. */
  readonly value: string;
  /** Normalized attributes by `{ns}local` key. */
  readonly attrs: ReadonlyMap<string, { readonly node: XNode; readonly value: string }>;
  readonly children: readonly Prepared[];
  /** Hash of the whole subtree; equal hashes mean "treated as identical". */
  readonly hash: string;
  /** 1-based index among same-named siblings (for the path). */
  index: number;
}

function hashString(s: string): string {
  // cyrb53: fast 53-bit string hash; collisions are astronomically unlikely at document scale.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function collapse(value: string): string {
  return value.replace(/[ \t\r\n]+/g, ' ').trim();
}

function isPreserve(node: XNode, inherited: boolean): boolean {
  for (const attr of node.attributes) {
    if (attr.namespaceURI === XML_NS && attr.localName === 'space') {
      return attr.value === 'preserve' ? true : attr.value === 'default' ? false : inherited;
    }
  }
  return inherited;
}

function prepare(
  node: XNode,
  options: Required<Pick<XmlDiffOptions, 'ignoreWhitespace' | 'ignoreComments'>> & {
    readonly ignorePis: boolean;
  },
  preserve: boolean,
): Prepared {
  const keepSpace = preserve || !options.ignoreWhitespace;
  const kind: XmlDiffNodeType =
    node.kind === 'text'
      ? 'text'
      : node.kind === 'comment'
        ? 'comment'
        : node.kind === 'pi'
          ? 'pi'
          : 'element';
  const attrs = new Map<string, { node: XNode; value: string }>();
  const children: Prepared[] = [];
  if (kind === 'element' || node.kind === 'document') {
    const childPreserve = node.kind === 'document' ? false : isPreserve(node, preserve);
    for (const a of node.attributes) {
      attrs.set(`{${a.namespaceURI}}${a.localName}`, { node: a, value: a.value });
    }
    for (const child of node.children) {
      if (child.kind === 'comment' && options.ignoreComments) {
        continue;
      }
      if (child.kind === 'pi' && options.ignorePis) {
        continue;
      }
      if (child.kind === 'text' && !(childPreserve || !options.ignoreWhitespace)) {
        if (collapse(child.value) === '') {
          continue;
        }
      }
      children.push(prepare(child, options, childPreserve));
    }
  }
  const rawValue =
    node.kind === 'text' || node.kind === 'comment' || node.kind === 'pi' ? node.value : '';
  const value = kind === 'text' && !keepSpace ? collapse(rawValue) : rawValue;
  const nameKey =
    kind === 'element'
      ? `{${node.namespaceURI}}${node.localName}`
      : kind === 'pi'
        ? `?${node.qname}`
        : `#${kind}`;
  const attrPart = [...attrs.entries()]
    .map(([k, v]) => `${k}=${v.value}`)
    .sort()
    .join('\u0001');
  const hash = hashString(
    `${kind}\u0000${nameKey}\u0000${value}\u0000${attrPart}\u0000${children.map((c) => c.hash).join(',')}`,
  );
  return { node, kind, nameKey, value, attrs, children, hash, index: 1 };
}

function assignIndexes(parent: Prepared): void {
  const counts = new Map<string, number>();
  for (const child of parent.children) {
    const key = `${child.kind}:${child.nameKey}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    child.index = n;
    assignIndexes(child);
  }
}

function pathStep(p: Prepared): string {
  switch (p.kind) {
    case 'element':
      return `${p.node.qname}[${p.index}]`;
    case 'text':
      return `text()[${p.index}]`;
    case 'comment':
      return `comment()[${p.index}]`;
    case 'pi':
      return `processing-instruction('${p.node.qname}')[${p.index}]`;
    default:
      return `@${p.node.qname}`;
  }
}

/** LCS pairs of two key sequences as `[leftIndex, rightIndex]` in increasing order. */
function lcsPairs(left: readonly string[], right: readonly string[]): [number, number][] {
  const n = left.length;
  const m = right.length;
  if (n === 0 || m === 0) {
    return [];
  }
  // Trim the common prefix and suffix first: most real diffs touch a small region.
  let start = 0;
  while (start < n && start < m && left[start] === right[start]) {
    start += 1;
  }
  let endL = n;
  let endR = m;
  while (endL > start && endR > start && left[endL - 1] === right[endR - 1]) {
    endL -= 1;
    endR -= 1;
  }
  const pairs: [number, number][] = [];
  for (let i = 0; i < start; i += 1) {
    pairs.push([i, i]);
  }
  const a = left.slice(start, endL);
  const b = right.slice(start, endR);
  if (a.length > 0 && b.length > 0) {
    if (a.length * b.length > MAX_LCS_CELLS) {
      // Greedy forward match: keeps linear time, may report extra add/remove pairs.
      const positions = new Map<string, number[]>();
      b.forEach((k, j) => {
        const list = positions.get(k);
        if (list === undefined) {
          positions.set(k, [j]);
        } else {
          list.push(j);
        }
      });
      let nextJ = 0;
      a.forEach((k, i) => {
        const list = positions.get(k);
        const j = list?.find((x) => x >= nextJ);
        if (j !== undefined) {
          pairs.push([start + i, start + j]);
          nextJ = j + 1;
        }
      });
    } else {
      const w = b.length + 1;
      const table = new Uint32Array((a.length + 1) * w);
      for (let i = a.length - 1; i >= 0; i -= 1) {
        for (let j = b.length - 1; j >= 0; j -= 1) {
          table[i * w + j] =
            a[i] === b[j]
              ? (table[(i + 1) * w + j + 1] as number) + 1
              : Math.max(table[(i + 1) * w + j] as number, table[i * w + j + 1] as number);
        }
      }
      let i = 0;
      let j = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
          pairs.push([start + i, start + j]);
          i += 1;
          j += 1;
        } else if ((table[(i + 1) * w + j] as number) >= (table[i * w + j + 1] as number)) {
          i += 1;
        } else {
          j += 1;
        }
      }
    }
  }
  for (let k = 0; endL + k < n; k += 1) {
    pairs.push([endL + k, endR + k]);
  }
  return pairs;
}

/**
 * Compares two XML documents structurally.
 *
 * Children are matched in two passes: first by identical subtree hash (so an inserted sibling does
 * not shift every later match), then, inside the gaps between those anchors, by element name in
 * order. Matched elements are compared recursively (attributes by name, text by value); unmatched
 * children are `added` or `removed`. Reordered siblings are reported as remove + add.
 */
export function diffXml(left: string, right: string, options: XmlDiffOptions = {}): XmlDiffResult {
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
  const maxDifferences = options.maxDifferences ?? DEFAULT_MAX_DIFFERENCES;
  const prep = {
    ignoreWhitespace: options.ignoreWhitespace ?? true,
    ignoreComments: options.ignoreComments ?? true,
    ignorePis: options.ignoreProcessingInstructions ?? false,
  };

  const sides: { readonly side: 'left' | 'right'; readonly text: string }[] = [
    { side: 'left', text: left },
    { side: 'right', text: right },
  ];
  const roots: Prepared[] = [];
  for (const { side, text } of sides) {
    const wf = checkWellFormedness(text);
    if (!wf.wellFormed) {
      return { ok: false, reason: 'not-well-formed', side, diagnostics: wf.diagnostics };
    }
    const tree = buildXmlTree(text, maxNodes);
    if (tree.truncated) {
      return { ok: false, reason: 'too-large', side, diagnostics: [] };
    }
    const root = prepare(tree.document, prep, false);
    assignIndexes(root);
    roots.push(root);
  }
  const [leftRoot, rightRoot] = roots as [Prepared, Prepared];

  const differences: XmlDifference[] = [];
  let truncated = false;
  const push = (d: XmlDifference): void => {
    if (differences.length >= maxDifferences) {
      truncated = true;
      return;
    }
    differences.push(d);
  };

  const span = (n: XNode): XmlDiffSpan => ({ offset: n.startOffset, endOffset: n.endOffset });
  const pathOf = (stack: readonly string[]): string => `/${stack.join('/')}`;

  const compareNodes = (l: Prepared, r: Prepared, stack: string[]): void => {
    if (l.hash === r.hash) {
      return;
    }
    const here = pathOf(stack);
    if (l.kind === 'text' || l.kind === 'comment' || l.kind === 'pi') {
      push({
        kind: 'changed',
        nodeType: l.kind,
        path: here,
        name: l.kind === 'pi' ? l.node.qname : '',
        leftValue: l.value,
        rightValue: r.value,
        left: span(l.node),
        right: span(r.node),
        anchorOffset: l.node.startOffset,
      });
      return;
    }
    // Elements: attributes by name first.
    for (const [key, la] of l.attrs) {
      const ra = r.attrs.get(key);
      if (ra === undefined) {
        push({
          kind: 'removed',
          nodeType: 'attribute',
          path: `${here}/@${la.node.qname}`,
          name: la.node.qname,
          leftValue: la.value,
          left: span(la.node),
          anchorOffset: la.node.startOffset,
        });
      } else if (ra.value !== la.value) {
        push({
          kind: 'changed',
          nodeType: 'attribute',
          path: `${here}/@${la.node.qname}`,
          name: la.node.qname,
          leftValue: la.value,
          rightValue: ra.value,
          left: span(la.node),
          right: span(ra.node),
          anchorOffset: la.node.startOffset,
        });
      }
    }
    for (const [key, ra] of r.attrs) {
      if (!l.attrs.has(key)) {
        push({
          kind: 'added',
          nodeType: 'attribute',
          path: `${here}/@${ra.node.qname}`,
          name: ra.node.qname,
          rightValue: ra.value,
          right: span(ra.node),
          anchorOffset: l.node.startOffset,
        });
      }
    }
    compareChildren(l, r, stack);
  };

  const compareChildren = (l: Prepared, r: Prepared, stack: string[]): void => {
    const lc = l.children;
    const rc = r.children;
    const anchors = lcsPairs(
      lc.map((c) => c.hash),
      rc.map((c) => c.hash),
    );
    anchors.push([lc.length, rc.length]);
    let li = 0;
    let ri = 0;
    for (const [al, ar] of anchors) {
      // Gap between anchors: pair by name in order, report the rest.
      const gapL = lc.slice(li, al);
      const gapR = rc.slice(ri, ar);
      const named = lcsPairs(
        gapL.map((c) => `${c.kind}:${c.nameKey}`),
        gapR.map((c) => `${c.kind}:${c.nameKey}`),
      );
      let gl = 0;
      let gr = 0;
      const flush = (toL: number, toR: number): void => {
        for (; gl < toL; gl += 1) {
          const c = gapL[gl] as Prepared;
          push(removedOrAdded('removed', c, [...stack, pathStep(c)], l));
        }
        for (; gr < toR; gr += 1) {
          const c = gapR[gr] as Prepared;
          push(removedOrAdded('added', c, [...stack, pathStep(c)], l));
        }
      };
      for (const [pl, pr] of named) {
        flush(pl, pr);
        const a = gapL[pl] as Prepared;
        const b = gapR[pr] as Prepared;
        compareNodes(a, b, [...stack, pathStep(a)]);
        gl = pl + 1;
        gr = pr + 1;
      }
      flush(gapL.length, gapR.length);
      li = al + 1;
      ri = ar + 1;
    }
  };

  const removedOrAdded = (
    kind: 'added' | 'removed',
    c: Prepared,
    stack: readonly string[],
    leftParent: Prepared,
  ): XmlDifference => {
    const isText = c.kind === 'text' || c.kind === 'comment' || c.kind === 'pi';
    return {
      kind,
      nodeType: c.kind,
      path: pathOf(stack),
      name: c.kind === 'element' || c.kind === 'pi' ? c.node.qname : '',
      ...(isText ? (kind === 'added' ? { rightValue: c.value } : { leftValue: c.value }) : {}),
      ...(kind === 'added' ? { right: span(c.node) } : { left: span(c.node) }),
      anchorOffset: kind === 'removed' ? c.node.startOffset : leftParent.node.startOffset,
    };
  };

  compareNodes(leftRoot, rightRoot, []);
  return { ok: true, equal: differences.length === 0 && !truncated, differences, truncated };
}
