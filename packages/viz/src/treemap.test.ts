import { buildOutline } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import { buildTreemapLayout, buildTreemapSvgDocument } from './index';

describe('buildTreemapLayout', () => {
  it('returns empty status when given zero nodes', () => {
    const layout = buildTreemapLayout([]);
    expect(layout.status).toBe('empty');
    expect(layout.rects).toEqual([]);
    expect(layout.terminalRects).toEqual([]);
    expect(layout.omittedCount).toBe(0);
    expect(layout.truncated).toBe(false);
  });

  it('fills the entire viewport for a single-node XML document', () => {
    const outline = buildOutline('<root attr="1"/>');
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const layout = buildTreemapLayout(outline.nodes, { width: 800, height: 600 });
    expect(layout.status).toBe('ok');
    expect(layout.terminalRects).toHaveLength(1);
    expect(layout.omittedCount).toBe(0);
    expect(layout.truncated).toBe(false);

    const only = layout.terminalRects[0];
    expect(only?.qname).toBe('root');
    expect(only?.x).toBe(0);
    expect(only?.y).toBe(0);
    expect(only?.width).toBe(800);
    expect(only?.height).toBe(600);
    expect(only?.area).toBe(480_000);
    expect(only?.share).toBeCloseTo(1, 6);
  });

  it('preserves parent and total viewport area and keeps every rect within bounds', () => {
    const xml = [
      '<akomaNtoso>',
      '  <act>',
      '    <meta><identification><FRBRWork><FRBRthis value="/a/b/c"/></FRBRWork></identification></meta>',
      '    <body>',
      '      <article><num>1</num><p>Alpha beta gamma delta epsilon zeta eta theta</p></article>',
      '      <article><num>2</num><p>Iota kappa lambda mu nu xi omicron pi</p></article>',
      '    </body>',
      '  </act>',
      '</akomaNtoso>',
    ].join('\n');
    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const width = 640;
    const height = 480;
    const layout = buildTreemapLayout(outline.nodes, { width, height, minArea: 0 });
    expect(layout.status).toBe('ok');
    expect(layout.omittedCount).toBe(0);

    const totalViewportArea = width * height;
    const leafAreaSum = layout.terminalRects.reduce((acc, r) => acc + r.area, 0);
    expect(leafAreaSum).toBeCloseTo(totalViewportArea, 5);

    const rectById = new Map(layout.rects.map((r) => [r.rectId, r]));
    const childrenByParentRect = new Map<number, typeof layout.rects>();

    for (const rect of layout.rects) {
      expect(rect.x).toBeGreaterThanOrEqual(-1e-9);
      expect(rect.y).toBeGreaterThanOrEqual(-1e-9);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1e-9);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height + 1e-9);
      expect(rect.width).toBeGreaterThanOrEqual(0);
      expect(rect.height).toBeGreaterThanOrEqual(0);

      if (rect.parentRectId !== null) {
        const parent = rectById.get(rect.parentRectId);
        expect(parent).toBeDefined();
        if (parent) {
          expect(rect.x).toBeGreaterThanOrEqual(parent.x - 1e-9);
          expect(rect.y).toBeGreaterThanOrEqual(parent.y - 1e-9);
          expect(rect.x + rect.width).toBeLessThanOrEqual(parent.x + parent.width + 1e-9);
          expect(rect.y + rect.height).toBeLessThanOrEqual(parent.y + parent.height + 1e-9);
        }
        const list = childrenByParentRect.get(rect.parentRectId) ?? [];
        childrenByParentRect.set(rect.parentRectId, [...list, rect]);
      }
    }

    for (const [parentRectId, children] of childrenByParentRect.entries()) {
      const parent = rectById.get(parentRectId);
      expect(parent).toBeDefined();
      if (parent) {
        const childAreaSum = children.reduce((acc, c) => acc + c.area, 0);
        expect(childAreaSum).toBeCloseTo(parent.area, 5);
      }
    }
  });

  it('truncates 5,000-level deep XML iteratively without stack overflow', () => {
    const depth = 5_000;
    const xml = `${'<a>'.repeat(depth)}x${'</a>'.repeat(depth)}`;
    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const layout = buildTreemapLayout(outline.nodes, { maxDepth: 10 });
    expect(layout.status).toBe('ok');
    expect(layout.maxDepth).toBe(5_000);
    expect(layout.effectiveMaxDepth).toBe(10);
    expect(layout.omittedByDepth).toBe(4_990);
    expect(layout.omittedCount).toBe(4_990);
    expect(layout.truncated).toBe(true);
    expect(layout.terminalRects).toHaveLength(1);
    expect(layout.terminalRects[0]?.depth).toBe(10);
    expect(layout.terminalRects[0]?.area).toBeCloseTo(layout.width * layout.height, 5);
  });

  it('omits children below minArea and above maxTiles while conserving area', () => {
    const bigPayload = 'Z'.repeat(500);
    const smallChildren = Array.from({ length: 15 }, (_, i) => `<s${i}/>`).join('');
    const xml = `<root><big>${bigPayload}</big>${smallChildren}</root>`;
    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const minAreaLayout = buildTreemapLayout(outline.nodes, {
      width: 640,
      height: 480,
      minArea: 5_000,
    });
    expect(minAreaLayout.omittedByMinArea).toBeGreaterThan(0);
    expect(minAreaLayout.truncated).toBe(true);
    expect(minAreaLayout.terminalRects.reduce((sum, r) => sum + r.area, 0)).toBeCloseTo(
      640 * 480,
      5,
    );

    const maxTilesLayout = buildTreemapLayout(outline.nodes, {
      width: 640,
      height: 480,
      minArea: 0,
      maxTiles: 4,
    });
    expect(maxTilesLayout.terminalRects.length).toBeLessThanOrEqual(4);
    expect(maxTilesLayout.omittedByMaxTiles).toBeGreaterThan(0);
    expect(maxTilesLayout.truncated).toBe(true);
    expect(maxTilesLayout.terminalRects.reduce((sum, r) => sum + r.area, 0)).toBeCloseTo(
      640 * 480,
      5,
    );
  });

  it('handles ~1 MiB documents quickly with bounded tile output', () => {
    const item = '<entry id="item"><title>Sample</title><body data="abcdefghij"/></entry>';
    const repeatCount = Math.ceil((1024 * 1024) / item.length);
    const xml = `<catalog>${item.repeat(repeatCount)}</catalog>`;
    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const startMs = Date.now();
    const layout = buildTreemapLayout(outline.nodes, { maxTiles: 80 });
    const elapsedMs = Date.now() - startMs;

    expect(layout.status).toBe('ok');
    expect(layout.terminalRects.length).toBeLessThanOrEqual(80);
    expect(layout.omittedCount).toBeGreaterThan(0);
    expect(layout.truncated).toBe(true);
    expect(layout.terminalRects.reduce((sum, r) => sum + r.area, 0)).toBeCloseTo(
      layout.width * layout.height,
      5,
    );
    expect(elapsedMs).toBeLessThan(2_000);
  });
});

describe('buildTreemapSvgDocument', () => {
  it('serializes a standalone SVG document with escaped labels and zero inline style attributes', () => {
    const outline = buildOutline('<root><alpha>one</alpha><beta>two</beta></root>');
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const layout = buildTreemapLayout(outline.nodes, { width: 400, height: 300, minArea: 0 });
    const svg = buildTreemapSvgDocument(layout, { title: 'Test <Treemap> & "Export"' });

    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('Test &lt;Treemap&gt; &amp; &quot;Export&quot;');
    expect(svg).toContain('>alpha</text>');
    expect(svg).toContain('>beta</text>');
    expect(svg).not.toContain('style=');
  });
});
