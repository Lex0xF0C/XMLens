import { SaxesParser } from 'saxes';
import type { Diagnostic } from './index';
import { checkWellFormedness } from './wellFormedness';

export interface XmlStatsOptions {
  /** Maximum number of elements to count before truncating (default: 500,000). */
  readonly maxElements?: number;
  /** Maximum number of largest-span element hot-spots to retain (default: 10). */
  readonly topHotspots?: number;
  /** Encoding assumed for the decoded JavaScript string (forwarded when diagnostics are produced). */
  readonly assumedEncoding?: string;
}

export interface ElementFrequencyEntry {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly count: number;
}

export interface AttributeFrequencyEntry {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly count: number;
}

export interface DepthHistogramEntry {
  readonly depth: number;
  readonly elementCount: number;
}

export interface NamespaceUsageEntry {
  readonly prefix: string;
  readonly uri: string;
  readonly declarationCount: number;
  readonly elementUsageCount: number;
  readonly attributeUsageCount: number;
}

export interface ElementSizeHotspot {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly spanLength: number;
  readonly depth: number;
}

export interface XmlNodeCounts {
  readonly text: number;
  readonly nonWhitespaceText: number;
  readonly cdata: number;
  readonly comment: number;
  readonly processingInstruction: number;
}

export interface XmlStatsData {
  readonly status: 'ok';
  readonly elementCount: number;
  readonly attributeCount: number;
  readonly maxDepth: number;
  readonly elementFrequency: readonly ElementFrequencyEntry[];
  readonly attributeFrequency: readonly AttributeFrequencyEntry[];
  readonly depthHistogram: readonly DepthHistogramEntry[];
  readonly namespaces: readonly NamespaceUsageEntry[];
  readonly nodeCounts: XmlNodeCounts;
  readonly sizeHotspots: readonly ElementSizeHotspot[];
  readonly truncated: boolean;
}

export type XmlStatsResult =
  | XmlStatsData
  | { readonly status: 'empty' }
  | { readonly status: 'not-well-formed'; readonly diagnostics: readonly Diagnostic[] };

const DEFAULT_MAX_ELEMENTS = 500_000;
const DEFAULT_TOP_HOTSPOTS = 10;

interface MutableElementFrequency {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  count: number;
}

interface MutableAttributeFrequency {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  count: number;
}

interface MutableNamespaceUsage {
  readonly prefix: string;
  readonly uri: string;
  declarationCount: number;
  elementUsageCount: number;
  attributeUsageCount: number;
}

interface ActiveElementFrame {
  readonly qname: string;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly startOffset: number;
  readonly depth: number;
}

function normalizeLimit(raw: number | undefined, fallback: number, min: number): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(min, Math.floor(raw));
}

function isWhitespaceOnly(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      return false;
    }
  }
  return true;
}

function compareHotspots(a: ElementSizeHotspot, b: ElementSizeHotspot): number {
  if (b.spanLength !== a.spanLength) {
    return b.spanLength - a.spanLength;
  }
  return a.startOffset - b.startOffset;
}

function recordHotspot(
  hotspots: ElementSizeHotspot[],
  candidate: ElementSizeHotspot,
  limit: number,
): void {
  if (limit <= 0) {
    return;
  }
  if (hotspots.length < limit) {
    hotspots.push(candidate);
    hotspots.sort(compareHotspots);
    return;
  }
  const smallest = hotspots[hotspots.length - 1];
  if (!smallest || compareHotspots(candidate, smallest) >= 0) {
    return;
  }
  hotspots[hotspots.length - 1] = candidate;
  hotspots.sort(compareHotspots);
}

/**
 * Computes structural XML statistics using `saxes` in pure TypeScript (DOM-free).
 *
 * - Counts elements, non-`xmlns` attributes, depth histogram and max depth, namespace declarations
 *   and usages (`prefix -> URI`), text/CDATA/comment/PI counts, and top-N UTF-16 element span
 *   hot-spots.
 * - Uses explicit iterative stacks so deeply nested documents (`5,000+` levels) never overflow the
 *   call stack.
 * - Returns a discriminated union (`ok` / `not-well-formed` / `empty`) and never throws.
 * - External DTDs/entities are never fetched and internal entities are never expanded.
 */
export function computeXmlStats(xml: string, options?: XmlStatsOptions): XmlStatsResult {
  if (xml.trim().length === 0) {
    return { status: 'empty' };
  }
  return runStats([xml], xml, options);
}

/**
 * Same statistics as {@link computeXmlStats}, but fed from decoded text chunks so the caller never
 * has to hold the whole document as one JavaScript string (`ADR-0017` decision 6). Chunks may split
 * the document anywhere (including inside tags). Peak memory is bounded by the largest chunk plus
 * the aggregate tables; hot-spot offsets are absolute UTF-16 offsets identical to the whole-string
 * variant. On malformed input a single generic `XML_SYNTAX_ERROR` diagnostic carrying the parser
 * message is returned (the whole-string fallback diagnostics need the full text).
 */
export function computeXmlStatsStreaming(
  chunks: Iterable<string>,
  options?: XmlStatsOptions,
): XmlStatsResult {
  return runStats(chunks, undefined, options);
}

function runStats(
  chunks: Iterable<string>,
  fullText: string | undefined,
  options?: XmlStatsOptions,
): XmlStatsResult {
  const maxElements = normalizeLimit(options?.maxElements, DEFAULT_MAX_ELEMENTS, 1);
  const topHotspots = normalizeLimit(options?.topHotspots, DEFAULT_TOP_HOTSPOTS, 0);

  const parser = new SaxesParser({ xmlns: true, position: true });
  const elementFreqMap = new Map<string, MutableElementFrequency>();
  const attributeFreqMap = new Map<string, MutableAttributeFrequency>();
  const depthMap = new Map<number, number>();
  const namespaceMap = new Map<string, MutableNamespaceUsage>();
  const stack: ActiveElementFrame[] = [];
  const hotspots: ElementSizeHotspot[] = [];

  let elementCount = 0;
  let attributeCount = 0;
  let maxDepth = 0;
  let textCount = 0;
  let nonWhitespaceTextCount = 0;
  let cdataCount = 0;
  let commentCount = 0;
  let piCount = 0;
  let pendingStartOffset = 0;
  let truncated = false;
  let ignoredDepth = 0;
  let hasError = false;
  let firstErrorMessage: string | undefined;
  let sawContent = false;
  let chunkBase = 0;
  let currentChunk = '';
  let lastLtAbs = 0;
  const maxEndOffset = fullText?.length ?? Number.POSITIVE_INFINITY;

  const getNamespaceEntry = (prefix: string, uri: string): MutableNamespaceUsage => {
    const key = `${prefix}\0${uri}`;
    let entry = namespaceMap.get(key);
    if (!entry) {
      entry = {
        prefix,
        uri,
        declarationCount: 0,
        elementUsageCount: 0,
        attributeUsageCount: 0,
      };
      namespaceMap.set(key, entry);
    }
    return entry;
  };

  parser.on('opentagstart', () => {
    if (truncated) {
      return;
    }
    // The nearest `<` before the parser position is either inside the current chunk or, when the
    // tag straddles a chunk boundary, the last `<` of an earlier chunk.
    const searchFrom = parser.position - 1 - chunkBase;
    const ltIdx = searchFrom >= 0 ? currentChunk.lastIndexOf('<', searchFrom) : -1;
    pendingStartOffset = ltIdx >= 0 ? chunkBase + ltIdx : lastLtAbs;
  });

  parser.on('opentag', (tag) => {
    if (truncated) {
      ignoredDepth += 1;
      return;
    }
    if (elementCount >= maxElements) {
      truncated = true;
      ignoredDepth = 1;
      return;
    }

    elementCount += 1;
    const depth = stack.length + 1;
    if (depth > maxDepth) {
      maxDepth = depth;
    }
    depthMap.set(depth, (depthMap.get(depth) ?? 0) + 1);

    const frame: ActiveElementFrame = {
      qname: tag.name,
      localName: tag.local,
      namespaceURI: tag.uri,
      startOffset: pendingStartOffset,
      depth,
    };
    stack.push(frame);

    const elKey = `${tag.uri}\0${tag.name}`;
    const existingEl = elementFreqMap.get(elKey);
    if (existingEl) {
      existingEl.count += 1;
    } else {
      elementFreqMap.set(elKey, {
        qname: tag.name,
        localName: tag.local,
        namespaceURI: tag.uri,
        count: 1,
      });
    }

    for (const [declPrefix, declUri] of Object.entries(tag.ns)) {
      getNamespaceEntry(declPrefix, declUri).declarationCount += 1;
    }

    const colonIdx = tag.name.indexOf(':');
    const elPrefix = colonIdx >= 0 ? tag.name.slice(0, colonIdx) : '';
    if (tag.uri.length > 0 || elPrefix.length > 0) {
      getNamespaceEntry(elPrefix, tag.uri).elementUsageCount += 1;
    }

    for (const attr of Object.values(tag.attributes)) {
      if (attr.name === 'xmlns' || attr.name.startsWith('xmlns:')) {
        continue;
      }
      attributeCount += 1;
      const attrKey = `${attr.uri}\0${attr.name}`;
      const existingAttr = attributeFreqMap.get(attrKey);
      if (existingAttr) {
        existingAttr.count += 1;
      } else {
        attributeFreqMap.set(attrKey, {
          qname: attr.name,
          localName: attr.local,
          namespaceURI: attr.uri,
          count: 1,
        });
      }

      if (attr.uri.length > 0 || attr.prefix.length > 0) {
        getNamespaceEntry(attr.prefix, attr.uri).attributeUsageCount += 1;
      }
    }
  });

  parser.on('closetag', () => {
    if (ignoredDepth > 0) {
      ignoredDepth -= 1;
      return;
    }
    const popped = stack.pop();
    if (!popped) {
      return;
    }
    const endOffset = Math.min(maxEndOffset, Math.max(popped.startOffset, parser.position));
    const spanLength = endOffset - popped.startOffset;
    recordHotspot(
      hotspots,
      {
        qname: popped.qname,
        localName: popped.localName,
        namespaceURI: popped.namespaceURI,
        startOffset: popped.startOffset,
        endOffset,
        spanLength,
        depth: popped.depth,
      },
      topHotspots,
    );
  });

  parser.on('text', (text) => {
    if (truncated || stack.length === 0 || text.length === 0) {
      return;
    }
    textCount += 1;
    if (!isWhitespaceOnly(text)) {
      nonWhitespaceTextCount += 1;
    }
  });

  parser.on('cdata', () => {
    if (truncated || stack.length === 0) {
      return;
    }
    cdataCount += 1;
  });

  parser.on('comment', () => {
    if (truncated) {
      return;
    }
    commentCount += 1;
  });

  parser.on('processinginstruction', () => {
    if (truncated) {
      return;
    }
    piCount += 1;
  });

  parser.on('error', (err) => {
    hasError = true;
    firstErrorMessage ??= err.message;
  });

  try {
    let written = 0;
    for (const chunk of chunks) {
      if (chunk.length === 0) {
        continue;
      }
      if (!sawContent && /\S/.test(chunk)) {
        sawContent = true;
      }
      chunkBase = written;
      currentChunk = chunk;
      parser.write(chunk);
      const lt = chunk.lastIndexOf('<');
      if (lt >= 0) {
        lastLtAbs = chunkBase + lt;
      }
      written += chunk.length;
    }
    parser.close();
  } catch (err: unknown) {
    hasError = true;
    firstErrorMessage ??= err instanceof Error ? err.message : String(err);
  }

  if (!sawContent) {
    return { status: 'empty' };
  }

  if (hasError && !truncated && fullText === undefined) {
    return {
      status: 'not-well-formed',
      diagnostics: [
        {
          severity: 'error',
          code: 'XML_SYNTAX_ERROR',
          messageKey: 'diagnostics.xml.syntaxError',
          params: { detail: firstErrorMessage ?? 'XML syntax error.' },
          source: 'parser',
        },
      ],
    };
  }

  if (hasError && !truncated && fullText !== undefined) {
    const xml = fullText;
    const wf = checkWellFormedness(
      xml,
      options?.assumedEncoding !== undefined
        ? { assumedEncoding: options.assumedEncoding }
        : undefined,
    );
    if (!wf.wellFormed) {
      const errorDiagnostics = wf.diagnostics.filter((diag) => diag.severity === 'error');
      const diagnostics =
        errorDiagnostics.length > 0
          ? wf.diagnostics
          : [
              {
                severity: 'error' as const,
                code: 'XML_SYNTAX_ERROR',
                messageKey: 'diagnostics.xml.syntaxError',
                params: { detail: 'XML syntax error.' },
                source: 'parser' as const,
              },
              ...wf.diagnostics,
            ];
      return {
        status: 'not-well-formed',
        diagnostics,
      };
    }
  }

  const elementFrequency: ElementFrequencyEntry[] = Array.from(elementFreqMap.values()).sort(
    (a, b) =>
      b.count - a.count ||
      a.qname.localeCompare(b.qname) ||
      a.namespaceURI.localeCompare(b.namespaceURI),
  );

  const attributeFrequency: AttributeFrequencyEntry[] = Array.from(attributeFreqMap.values()).sort(
    (a, b) =>
      b.count - a.count ||
      a.qname.localeCompare(b.qname) ||
      a.namespaceURI.localeCompare(b.namespaceURI),
  );

  const depthHistogram: DepthHistogramEntry[] = Array.from(depthMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([depth, count]) => ({ depth, elementCount: count }));

  const namespaces: NamespaceUsageEntry[] = Array.from(namespaceMap.values()).sort(
    (a, b) => a.prefix.localeCompare(b.prefix) || a.uri.localeCompare(b.uri),
  );

  return {
    status: 'ok',
    elementCount,
    attributeCount,
    maxDepth,
    elementFrequency,
    attributeFrequency,
    depthHistogram,
    namespaces,
    nodeCounts: {
      text: textCount,
      nonWhitespaceText: nonWhitespaceTextCount,
      cdata: cdataCount,
      comment: commentCount,
      processingInstruction: piCount,
    },
    sizeHotspots: hotspots,
    truncated,
  };
}
