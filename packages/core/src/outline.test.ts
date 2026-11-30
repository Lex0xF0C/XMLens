import { describe, expect, it } from 'vitest';
import {
  buildOutline,
  findOutlineNodeAtOffset,
  getOutlineNodeSpan,
  getXPathAtOffset,
} from './index';

describe('buildOutline', () => {
  it('returns empty or not-well-formed without throwing', () => {
    expect(buildOutline('')).toEqual({ status: 'empty' });
    expect(buildOutline(' \n\t ')).toEqual({ status: 'empty' });

    const malformed = buildOutline('<root><broken></root>');
    expect(malformed.status).toBe('not-well-formed');
    if (malformed.status === 'not-well-formed') {
      expect(malformed.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }
  });

  it('builds a flat pre-order index tree matching getXPathAtOffset UTF-16 offsets, BOM, CJK, surrogate pairs, mixed content, and namespaces', () => {
    const xml =
      '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<akn:doc xmlns:akn="urn:akn" xmlns="urn:def">\n' +
      '  <p>日本語𠮷 <b>bold</b></p>\n' +
      '  <leaf xmlns=""/>\n' +
      '</akn:doc>';

    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') {
      throw new Error('Expected valid outline');
    }

    expect(outline.truncated).toBe(false);
    expect(outline.maxDepth).toBe(3);
    expect(outline.nodes).toEqual([
      {
        id: 0,
        parentId: null,
        qname: 'akn:doc',
        localName: 'doc',
        namespaceURI: 'urn:akn',
        startOffset: xml.indexOf('<akn:doc'),
        endOffset: xml.length,
        childCount: 2,
        depth: 1,
      },
      {
        id: 1,
        parentId: 0,
        qname: 'p',
        localName: 'p',
        namespaceURI: 'urn:def',
        startOffset: xml.indexOf('<p>'),
        endOffset: xml.indexOf('</p>') + 4,
        childCount: 1,
        depth: 2,
      },
      {
        id: 2,
        parentId: 1,
        qname: 'b',
        localName: 'b',
        namespaceURI: 'urn:def',
        startOffset: xml.indexOf('<b>'),
        endOffset: xml.indexOf('</b>') + 4,
        childCount: 0,
        depth: 3,
      },
      {
        id: 3,
        parentId: 0,
        qname: 'leaf',
        localName: 'leaf',
        namespaceURI: '',
        startOffset: xml.indexOf('<leaf'),
        endOffset: xml.indexOf('<leaf xmlns=""/>') + '<leaf xmlns=""/>'.length,
        childCount: 0,
        depth: 2,
      },
    ]);

    // Verify exact parity with getXPathAtOffset spans and boundary lookup rules.
    for (const offset of [
      0,
      1,
      xml.indexOf('<akn:doc'),
      xml.indexOf('<akn:doc') + 1,
      xml.indexOf('𠮷'),
      xml.indexOf('bold'),
      xml.indexOf('</b>') + 4,
      xml.indexOf('<leaf') + 2,
      xml.length,
    ]) {
      const xp = getXPathAtOffset(xml, offset);
      const found = findOutlineNodeAtOffset(outline.nodes, offset);
      expect(xp.ok).toBe(true);
      if (xp.ok) {
        const lastSeg = xp.segments[xp.segments.length - 1] ?? null;
        if (lastSeg === null) {
          expect(found).toBeNull();
        } else {
          expect(found).not.toBeNull();
          expect(found?.qname).toBe(lastSeg.qname);
          expect(found?.namespaceURI).toBe(lastSeg.namespaceURI);
          expect(found?.startOffset).toBe(lastSeg.start);
          expect(found?.endOffset).toBe(lastSeg.end);
        }
      }
    }

    expect(getOutlineNodeSpan(outline.nodes, 2)).toEqual({
      nodeId: 2,
      startOffset: xml.indexOf('<b>'),
      endOffset: xml.indexOf('</b>') + 4,
    });
    expect(getOutlineNodeSpan(outline.nodes, -1)).toBeNull();
    expect(getOutlineNodeSpan(outline.nodes, 99)).toBeNull();
    expect(getOutlineNodeSpan(outline.nodes, 1.5)).toBeNull();
    expect(findOutlineNodeAtOffset(outline.nodes, Number.NaN)).toBeNull();
  });

  it('honors maxNodes cap iteratively and handles 5,000+ nesting levels plus ~1 MiB documents', () => {
    const capped = buildOutline('<root><a/><b/><c/></root>', { maxNodes: 2 });
    expect(capped.status).toBe('ok');
    if (capped.status === 'ok') {
      expect(capped.truncated).toBe(true);
      expect(capped.nodes).toHaveLength(2);
      expect(capped.nodes[0]?.endOffset).toBe('<root><a/><b/><c/></root>'.length);
    }

    const depth = 5000;
    const deepXml = `${'<a>'.repeat(depth)}leaf${'</a>'.repeat(depth)}`;
    const deepOutline = buildOutline(deepXml);
    expect(deepOutline.status).toBe('ok');
    if (deepOutline.status === 'ok') {
      expect(deepOutline.nodes).toHaveLength(depth);
      expect(deepOutline.maxDepth).toBe(depth);
      const leaf = findOutlineNodeAtOffset(deepOutline.nodes, deepXml.indexOf('leaf') + 1);
      expect(leaf?.id).toBe(depth - 1);
      expect(leaf?.depth).toBe(depth);
    }

    const item = '<item code="x">Alpha Beta Gamma Delta 0123456789</item>\n';
    const repeatCount = Math.ceil((1024 * 1024) / item.length);
    const largeXml = `<root>\n${item.repeat(repeatCount)}</root>`;
    expect(largeXml.length).toBeGreaterThanOrEqual(1024 * 1024);

    const startedAt = Date.now();
    const largeOutline = buildOutline(largeXml);
    const elapsedMs = Date.now() - startedAt;

    expect(largeOutline.status).toBe('ok');
    if (largeOutline.status === 'ok') {
      expect(largeOutline.nodes).toHaveLength(repeatCount + 1);
    }
    expect(elapsedMs).toBeLessThan(5000);
  });
});
