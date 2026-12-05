import { computeOutlineSourceSignature } from '../../packages/app/src/outline/outlineSourceSignature';
import {
  buildOutline,
  checkWellFormedness,
  computeXmlStats,
  formatXml,
  getXPathAtOffset,
  getXPathFromOutline,
  type OutlineNode,
} from '../../packages/core/src/index';
import { buildTreemapLayout } from '../../packages/viz/src/index';
import {
  DOCUMENT_SHAPES,
  generateSyntheticXml,
  TARGET_MIB_SIZES,
  type DocumentShape,
} from './generator';

export interface TimingMetric {
  readonly medianMs: number;
  readonly minMs: number;
  readonly maxMs: number;
  readonly samplesMs: readonly number[];
}

export interface BenchmarkRow {
  readonly shape: DocumentShape;
  readonly targetMib: number;
  readonly utf8Bytes: number;
  readonly utf16Chars: number;
  readonly wellFormedness: TimingMetric & {
    readonly wellFormed: boolean;
    readonly elementCount: number;
  };
  readonly buildOutline: TimingMetric & {
    readonly nodeCount: number;
    readonly maxDepth: number;
    readonly truncated: boolean;
  };
  readonly computeXmlStats: TimingMetric & {
    readonly elementCount: number;
    readonly maxDepth: number;
    readonly truncated: boolean;
    readonly hotspotCount: number;
  };
  readonly getXPathAtOffset: TimingMetric & {
    readonly ok: boolean;
    readonly segmentCount: number;
    readonly xpathLength: number;
  };
  readonly getXPathFromOutline: TimingMetric & {
    readonly ok: boolean;
    readonly segmentCount: number;
    readonly xpathLength: number;
  };
  readonly outlineSourceSignature: TimingMetric & {
    readonly length: number;
  };
  readonly formatXml: TimingMetric & {
    readonly ok: boolean;
    readonly outputChars: number;
    readonly expansionRatio: number;
    readonly coreLimitReached: boolean;
    readonly exceedsCurrent1MiBAppCap: boolean;
  };
  readonly buildTreemapLayout: TimingMetric & {
    readonly rectCount: number;
    readonly terminalTileCount: number;
    readonly omittedCount: number;
    readonly truncated: boolean;
  };
}

export interface BenchmarkOptions {
  readonly shapes?: readonly DocumentShape[];
  readonly targetMibSizes?: readonly number[];
  readonly warmupRuns?: number;
  readonly measuredRuns?: number;
  readonly now?: () => number;
  readonly onRow?: (row: BenchmarkRow) => void;
}

const APP_PREVIEW_MAX_BYTES = 1024 * 1024;

function measureMedian<T>(
  warmupRuns: number,
  measuredRuns: number,
  now: () => number,
  fn: () => T,
): { readonly timing: TimingMetric; readonly lastResult: T } {
  let lastResult!: T;
  for (let w = 0; w < warmupRuns; w += 1) {
    lastResult = fn();
  }

  const samples: number[] = [];
  for (let i = 0; i < measuredRuns; i += 1) {
    const start = now();
    lastResult = fn();
    const end = now();
    samples.push(Math.max(0, end - start));
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length % 2 === 1
      ? (sorted[mid] ?? 0)
      : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;

  return {
    timing: {
      medianMs,
      minMs: sorted[0] ?? 0,
      maxMs: sorted[sorted.length - 1] ?? 0,
      samplesMs: samples,
    },
    lastResult,
  };
}

/**
 * Runs Spike S5 benchmarks across synthetic document shapes and byte sizes.
 * Pure ES2022 (DOM-free); injects `now` clock for sub-millisecond timing in Node.
 */
export function runLargeDocBenchmarks(options?: BenchmarkOptions): readonly BenchmarkRow[] {
  const shapes = options?.shapes ?? DOCUMENT_SHAPES;
  const sizes = options?.targetMibSizes ?? TARGET_MIB_SIZES;
  const warmupRuns = options?.warmupRuns ?? 1;
  const measuredRuns = options?.measuredRuns ?? 5;
  const now = options?.now ?? (() => Date.now());

  const rows: BenchmarkRow[] = [];

  for (const mib of sizes) {
    const targetBytes = Math.round(mib * 1024 * 1024);
    for (const shape of shapes) {
      const doc = generateSyntheticXml(shape, targetBytes);

      const wfRun = measureMedian(warmupRuns, measuredRuns, now, () =>
        checkWellFormedness(doc.xml),
      );
      const outlineRun = measureMedian(warmupRuns, measuredRuns, now, () => buildOutline(doc.xml));
      const statsRun = measureMedian(warmupRuns, measuredRuns, now, () => computeXmlStats(doc.xml));
      const xpathRun = measureMedian(warmupRuns, measuredRuns, now, () =>
        getXPathAtOffset(doc.xml, doc.interiorOffset),
      );
      const formatRun = measureMedian(warmupRuns, measuredRuns, now, () => formatXml(doc.xml));

      const outlineNodes: readonly OutlineNode[] =
        outlineRun.lastResult.status === 'ok' ? outlineRun.lastResult.nodes : [];
      const xpathFromOutlineRun = measureMedian(warmupRuns, measuredRuns, now, () =>
        getXPathFromOutline(outlineNodes, doc.interiorOffset),
      );
      const signatureRun = measureMedian(warmupRuns, measuredRuns, now, () =>
        computeOutlineSourceSignature(doc.xml),
      );
      const treemapRun = measureMedian(warmupRuns, measuredRuns, now, () =>
        buildTreemapLayout(outlineNodes),
      );

      const formatRes = formatRun.lastResult;
      const formattedChars = formatRes.ok ? formatRes.formatted.length : 0;
      const coreLimitReached =
        !formatRes.ok &&
        formatRes.diagnostics.some(
          (diag) => diag.code === 'XML_FORMAT_OUTPUT_TOO_LARGE' || diag.code.includes('TOO_LARGE'),
        );

      const treemapRes = treemapRun.lastResult;

      const row: BenchmarkRow = {
        shape,
        targetMib: mib,
        utf8Bytes: doc.utf8Bytes,
        utf16Chars: doc.utf16Chars,
        wellFormedness: {
          ...wfRun.timing,
          wellFormed: wfRun.lastResult.wellFormed,
          elementCount: wfRun.lastResult.elementCount,
        },
        buildOutline: {
          ...outlineRun.timing,
          nodeCount: outlineRun.lastResult.status === 'ok' ? outlineRun.lastResult.nodes.length : 0,
          maxDepth: outlineRun.lastResult.status === 'ok' ? outlineRun.lastResult.maxDepth : 0,
          truncated:
            outlineRun.lastResult.status === 'ok' ? outlineRun.lastResult.truncated : false,
        },
        computeXmlStats: {
          ...statsRun.timing,
          elementCount: statsRun.lastResult.status === 'ok' ? statsRun.lastResult.elementCount : 0,
          maxDepth: statsRun.lastResult.status === 'ok' ? statsRun.lastResult.maxDepth : 0,
          truncated: statsRun.lastResult.status === 'ok' ? statsRun.lastResult.truncated : false,
          hotspotCount:
            statsRun.lastResult.status === 'ok' ? statsRun.lastResult.sizeHotspots.length : 0,
        },
        getXPathAtOffset: {
          ...xpathRun.timing,
          ok: xpathRun.lastResult.ok,
          segmentCount: xpathRun.lastResult.ok ? xpathRun.lastResult.segments.length : 0,
          xpathLength: xpathRun.lastResult.ok ? xpathRun.lastResult.xpath.length : 0,
        },
        getXPathFromOutline: {
          ...xpathFromOutlineRun.timing,
          ok: xpathFromOutlineRun.lastResult.ok,
          segmentCount: xpathFromOutlineRun.lastResult.segments.length,
          xpathLength: xpathFromOutlineRun.lastResult.xpath.length,
        },
        outlineSourceSignature: {
          ...signatureRun.timing,
          length: signatureRun.lastResult.length,
        },
        formatXml: {
          ...formatRun.timing,
          ok: formatRes.ok,
          outputChars: formattedChars,
          expansionRatio:
            doc.utf16Chars > 0 ? Math.round((formattedChars / doc.utf16Chars) * 100) / 100 : 0,
          coreLimitReached,
          exceedsCurrent1MiBAppCap: doc.utf8Bytes > APP_PREVIEW_MAX_BYTES,
        },
        buildTreemapLayout: {
          ...treemapRun.timing,
          rectCount: treemapRes.status === 'ok' ? treemapRes.rects.length : 0,
          terminalTileCount: treemapRes.status === 'ok' ? treemapRes.terminalRects.length : 0,
          omittedCount: treemapRes.status === 'ok' ? treemapRes.omittedCount : 0,
          truncated: treemapRes.status === 'ok' ? treemapRes.truncated : false,
        },
      };
      rows.push(row);
      options?.onRow?.(row);
    }
  }

  return rows;
}
