import { describe, expect, it } from 'vitest';
import { buildOutline, checkWellFormedness, getXPathAtOffset } from '../../packages/core/src/index';
import { runLargeDocBenchmarks } from './benchmark';
import { generateSyntheticXml, utf8ByteLength, type DocumentShape } from './generator';

describe('spikes/large-doc generator and benchmark smoke', () => {
  const shapes: readonly DocumentShape[] = ['flat', 'medium-depth', 'realistic-akn-cjk'];

  it('generates deterministic, well-formed synthetic XML documents matching target byte budgets', () => {
    for (const shape of shapes) {
      const targetBytes = 32 * 1024;
      const first = generateSyntheticXml(shape, targetBytes);
      const second = generateSyntheticXml(shape, targetBytes);

      expect(first.xml).toBe(second.xml);
      expect(first.utf8Bytes).toBe(utf8ByteLength(first.xml));
      expect(first.utf8Bytes).toBeGreaterThanOrEqual(targetBytes - 512);
      expect(first.utf8Bytes).toBeLessThanOrEqual(targetBytes);

      const wf = checkWellFormedness(first.xml);
      expect(wf.wellFormed).toBe(true);

      const xpath = getXPathAtOffset(first.xml, first.interiorOffset);
      expect(xpath.ok).toBe(true);
      if (shape === 'medium-depth' && xpath.ok) {
        expect(xpath.segments.length).toBeGreaterThanOrEqual(50);
        expect(xpath.segments.length).toBeLessThanOrEqual(201);
      }

      const outline = buildOutline(first.xml);
      expect(outline.status).toBe('ok');
    }
  });

  it('runs the full core + viz benchmark harness cleanly at small size', () => {
    const rows = runLargeDocBenchmarks({
      shapes: ['flat', 'medium-depth', 'realistic-akn-cjk'],
      targetMibSizes: [0.03125],
      warmupRuns: 1,
      measuredRuns: 2,
    });
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.wellFormedness.wellFormed).toBe(true);
      expect(row.buildOutline.nodeCount).toBeGreaterThan(0);
      expect(row.computeXmlStats.elementCount).toBeGreaterThan(0);
      expect(row.getXPathAtOffset.ok).toBe(true);
      expect(row.getXPathFromOutline.ok).toBe(true);
      expect(row.getXPathFromOutline.segmentCount).toBe(row.getXPathAtOffset.segmentCount);
      expect(row.getXPathFromOutline.xpathLength).toBe(row.getXPathAtOffset.xpathLength);
      expect(row.outlineSourceSignature.length).toBe(row.utf16Chars);
      expect(row.formatXml.ok).toBe(true);
      expect(row.buildTreemapLayout.terminalTileCount).toBeGreaterThan(0);
    }
  });
});
