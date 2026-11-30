import { describe, expect, it } from 'vitest';
import { computeXmlStats } from './index';

describe('computeXmlStats', () => {
  it('returns empty for whitespace-only inputs and not-well-formed for malformed XML without throwing', () => {
    expect(computeXmlStats('')).toEqual({ status: 'empty' });
    expect(computeXmlStats('   \n\t ')).toEqual({ status: 'empty' });

    const malformed = computeXmlStats('<root><broken></root>');
    expect(malformed.status).toBe('not-well-formed');
    if (malformed.status === 'not-well-formed') {
      expect(malformed.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }

    const unbound = computeXmlStats('<ns:root/>');
    expect(unbound.status).toBe('not-well-formed');
    if (unbound.status === 'not-well-formed') {
      expect(unbound.diagnostics.map((d) => d.code)).toContain('XML_UNBOUND_NAMESPACE_PREFIX');
    }
  });

  it('matches golden expectations for element/attribute frequencies, depth histogram, namespaces, node counts, and UTF-16 hot-spots', () => {
    const xml =
      '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!-- prologue comment -->\n' +
      '<?xml-stylesheet type="text/xsl" href="view.xsl"?>\n' +
      '<akn:root xmlns:akn="urn:akn" xmlns="urn:default" xmlns:xlink="urn:xlink" version="1.0">\n' +
      '  <meta xlink:href="#m1">\n' +
      '    <!-- inner comment -->\n' +
      '    <note>Hello <b>日本語𠮷</b> <![CDATA[raw & <text>]]></note>\n' +
      '  </meta>\n' +
      '  <body xmlns:akn="urn:akn-v2" xmlns="">\n' +
      '    <akn:item code="A">first</akn:item>\n' +
      '    <akn:item code="B">second item with longer text</akn:item>\n' +
      '    <?pi-inside data?>\n' +
      '  </body>\n' +
      '</akn:root>';

    const stats = computeXmlStats(xml, { topHotspots: 3 });
    expect(stats.status).toBe('ok');
    if (stats.status !== 'ok') {
      throw new Error('Expected well-formed XML stats');
    }

    expect(stats.truncated).toBe(false);
    expect(stats.elementCount).toBe(7);
    expect(stats.attributeCount).toBe(4); // version, xlink:href, code x2 (xmlns declarations excluded)
    expect(stats.maxDepth).toBe(4);

    expect(stats.depthHistogram).toEqual([
      { depth: 1, elementCount: 1 },
      { depth: 2, elementCount: 2 },
      { depth: 3, elementCount: 3 },
      { depth: 4, elementCount: 1 },
    ]);

    expect(stats.elementFrequency).toEqual([
      { qname: 'akn:item', localName: 'item', namespaceURI: 'urn:akn-v2', count: 2 },
      { qname: 'akn:root', localName: 'root', namespaceURI: 'urn:akn', count: 1 },
      { qname: 'b', localName: 'b', namespaceURI: 'urn:default', count: 1 },
      { qname: 'body', localName: 'body', namespaceURI: '', count: 1 },
      { qname: 'meta', localName: 'meta', namespaceURI: 'urn:default', count: 1 },
      { qname: 'note', localName: 'note', namespaceURI: 'urn:default', count: 1 },
    ]);

    expect(stats.attributeFrequency).toEqual([
      { qname: 'code', localName: 'code', namespaceURI: '', count: 2 },
      { qname: 'version', localName: 'version', namespaceURI: '', count: 1 },
      { qname: 'xlink:href', localName: 'href', namespaceURI: 'urn:xlink', count: 1 },
    ]);

    expect(stats.namespaces).toEqual([
      {
        prefix: '',
        uri: '',
        declarationCount: 1,
        elementUsageCount: 0,
        attributeUsageCount: 0,
      },
      {
        prefix: '',
        uri: 'urn:default',
        declarationCount: 1,
        elementUsageCount: 3,
        attributeUsageCount: 0,
      },
      {
        prefix: 'akn',
        uri: 'urn:akn',
        declarationCount: 1,
        elementUsageCount: 1,
        attributeUsageCount: 0,
      },
      {
        prefix: 'akn',
        uri: 'urn:akn-v2',
        declarationCount: 1,
        elementUsageCount: 2,
        attributeUsageCount: 0,
      },
      {
        prefix: 'xlink',
        uri: 'urn:xlink',
        declarationCount: 1,
        elementUsageCount: 0,
        attributeUsageCount: 1,
      },
    ]);

    expect(stats.nodeCounts).toEqual({
      text: 15, // 11 structural whitespace segments + 4 non-whitespace text segments
      nonWhitespaceText: 4, // 'Hello ', '日本語𠮷', 'first', 'second item with longer text'
      cdata: 1,
      comment: 2,
      processingInstruction: 2,
    });

    expect(stats.sizeHotspots).toHaveLength(3);
    const rootHotspot = stats.sizeHotspots[0];
    expect(rootHotspot?.qname).toBe('akn:root');
    expect(rootHotspot?.depth).toBe(1);
    if (rootHotspot) {
      expect(xml.slice(rootHotspot.startOffset, rootHotspot.endOffset)).toMatch(
        /^<akn:root[\s\S]*<\/akn:root>$/,
      );
      expect(rootHotspot.spanLength).toBe(rootHotspot.endOffset - rootHotspot.startOffset);
    }
    expect(stats.sizeHotspots[1]?.qname).toBe('body');
    expect(stats.sizeHotspots[2]?.qname).toBe('meta');
  });

  it('honors maxElements cap with an explicit truncation flag and survives 5,000+ nesting levels iteratively', () => {
    const capped = computeXmlStats('<root><a/><b/><c/></root>', { maxElements: 3 });
    expect(capped.status).toBe('ok');
    if (capped.status === 'ok') {
      expect(capped.truncated).toBe(true);
      expect(capped.elementCount).toBe(3);
      expect(capped.sizeHotspots[0]?.qname).toBe('root');
      expect(capped.sizeHotspots[0]?.endOffset).toBe('<root><a/><b/><c/></root>'.length);
    }

    const exact = computeXmlStats('<root><a/><b/></root>', { maxElements: 3 });
    expect(exact.status).toBe('ok');
    if (exact.status === 'ok') {
      expect(exact.truncated).toBe(false);
      expect(exact.elementCount).toBe(3);
    }

    const depth = 5000;
    const deepXml = `${'<a>'.repeat(depth)}leaf${'</a>'.repeat(depth)}`;
    const deepStats = computeXmlStats(deepXml, { topHotspots: 2 });
    expect(deepStats.status).toBe('ok');
    if (deepStats.status === 'ok') {
      expect(deepStats.elementCount).toBe(depth);
      expect(deepStats.maxDepth).toBe(depth);
      expect(deepStats.truncated).toBe(false);
      expect(deepStats.sizeHotspots[0]?.spanLength).toBe(deepXml.length);
    }
  });

  it('does not expand internal DTD entities and processes ~1 MiB documents quickly', () => {
    const billionLaughs =
      '<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><lolz>&lol2;</lolz>';
    const entityStats = computeXmlStats(billionLaughs);
    expect(entityStats.status).toBe('ok');
    if (entityStats.status === 'ok') {
      expect(entityStats.elementCount).toBe(1);
    }

    const item = '<item code="x">Alpha Beta Gamma Delta 0123456789</item>\n';
    const repeatCount = Math.ceil((1024 * 1024) / item.length);
    const largeXml = `<root>\n${item.repeat(repeatCount)}</root>`;
    expect(largeXml.length).toBeGreaterThanOrEqual(1024 * 1024);

    const startedAt = Date.now();
    const result = computeXmlStats(largeXml);
    const elapsedMs = Date.now() - startedAt;

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.elementCount).toBe(repeatCount + 1);
    }
    expect(elapsedMs).toBeLessThan(5000);
  });
});
