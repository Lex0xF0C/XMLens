import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { buildLayerMap, elementContentKinds } from './xsdLayers';
import { buildXsdOverview, classifyDesignStyle } from './xsdOverview';

const idx = (body: string): XsdIndex => {
  const r = buildXsdIndex(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`,
  );
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

// Synthetic document model: a recursive hierarchy, blocks of text, inline markup, values, markers.
const DOC = `
  <xs:element name="doc"><xs:annotation><xs:documentation xml:lang="en">Root.</xs:documentation><xs:documentation xml:lang="ja">根。</xs:documentation></xs:annotation>
    <xs:complexType><xs:sequence>
      <xs:element name="meta" type="MetaType"/>
      <xs:element ref="section" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
  <xs:complexType name="MetaType"><xs:sequence>
    <xs:element name="title" type="xs:string"/>
    <xs:element name="draft" type="Empty" minOccurs="0"/>
  </xs:sequence></xs:complexType>
  <xs:complexType name="Empty"><xs:attribute name="by" type="xs:string"/></xs:complexType>
  <xs:element name="section" type="SectionType"/>
  <xs:complexType name="SectionType"><xs:sequence>
    <xs:element name="heading" type="xs:string"/>
    <xs:choice maxOccurs="unbounded"><xs:element ref="section"/><xs:element ref="p"/></xs:choice>
  </xs:sequence></xs:complexType>
  <xs:element name="p" type="Inline"/>
  <xs:complexType name="Inline" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
    <xs:element ref="b"/><xs:element ref="ref"/>
  </xs:choice></xs:complexType>
  <xs:element name="b" type="Inline"/>
  <xs:element name="ref"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
    <xs:attribute name="href" type="xs:anyURI"/></xs:extension></xs:simpleContent></xs:complexType></xs:element>
  <xs:element name="open"/>`;

describe('elementContentKinds', () => {
  it('reads global, local, anonymous, and typed elements', () => {
    const kinds = elementContentKinds(idx(DOC));
    expect(kinds.get('doc')).toEqual(['elementOnly']);
    expect(kinds.get('meta')).toEqual(['elementOnly']);
    expect(kinds.get('title')).toEqual(['simple']);
    expect(kinds.get('draft')).toEqual(['empty']);
    expect(kinds.get('p')).toEqual(['mixed']);
    expect(kinds.get('ref')).toEqual(['simple']);
    expect(kinds.get('open')).toEqual(['any']);
  });
});

describe('buildLayerMap', () => {
  const map = buildLayerMap(idx(DOC));
  const layer = (n: string) => map.byName.get(n)?.layer;

  it('classifies element names into layers', () => {
    expect(layer('doc')).toBe('root');
    expect(layer('open')).toBe('root');
    expect(layer('section')).toBe('hierarchy');
    expect(layer('meta')).toBe('container');
    expect(layer('p')).toBe('block');
    expect(layer('b')).toBe('inline');
    expect(layer('title')).toBe('value');
    expect(layer('ref')).toBe('value');
    expect(layer('draft')).toBe('marker');
  });

  it('lists recursive groups, including self-recursion', () => {
    expect(map.cycles).toContainEqual(['section']);
    expect(map.cycles).toContainEqual(['b']);
    expect(map.byName.get('section')?.recursive).toBe(true);
    expect(map.byName.get('p')?.recursive).toBe(false);
  });

  it('counts parent/child pairs between layers', () => {
    const flow = (from: string, to: string) =>
      map.flows.find((f) => f.from === from && f.to === to)?.count;
    expect(flow('root', 'hierarchy')).toBe(1);
    expect(flow('hierarchy', 'block')).toBe(1);
    expect(flow('block', 'inline')).toBe(1);
    expect(flow('container', 'value')).toBe(1);
    expect(map.counts.get('value')).toBe(3);
  });

  it('orders entries by layer and caps cycles', () => {
    expect(map.entries[0]?.layer).toBe('root');
    expect(map.entries.at(-1)?.layer).toBe('marker');
    const capped = buildLayerMap(idx(DOC), { maxCycles: 1 });
    expect(capped.cycles).toHaveLength(1);
    expect(capped.truncated).toBe(true);
  });

  it('records names declared with different content kinds', () => {
    const m = buildLayerMap(
      idx(`<xs:element name="a"><xs:complexType><xs:sequence>
        <xs:element name="x" type="xs:string"/>
        <xs:element name="y"><xs:complexType><xs:sequence><xs:element name="x"><xs:complexType><xs:sequence><xs:element name="z" type="xs:int"/></xs:sequence></xs:complexType></xs:element></xs:sequence></xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>`),
    );
    expect(m.byName.get('x')?.kinds).toEqual(['elementOnly', 'simple']);
  });
});

describe('buildXsdOverview', () => {
  it('summarizes size, roots, kinds, recursion, and documentation', () => {
    const index = idx(DOC);
    const o = buildXsdOverview(index, buildLayerMap(index));
    expect(o.counts.find((c) => c.kind === 'element')).toEqual({
      kind: 'element',
      main: 6,
      total: 6,
    });
    expect(o.roots[0]).toEqual({ name: 'doc', key: 'element:doc', reach: 9 });
    expect(o.roots.map((r) => r.name)).toEqual(['doc', 'open']);
    expect(o.recursiveNames).toBe(2);
    expect(o.contentKinds.get('mixed')).toBe(2);
    expect(o.documentation.find((d) => d.kind === 'element')).toEqual({
      kind: 'element',
      total: 6,
      documented: 1,
    });
    expect(o.languages).toEqual([
      { lang: 'en', count: 1 },
      { lang: 'ja', count: 1 },
    ]);
  });

  it('suggests a design style from where names are declared', () => {
    expect(classifyDesignStyle(0.9, 0.9)).toBe('gardenOfEden');
    expect(classifyDesignStyle(0.9, 0.1)).toBe('salamiSlice');
    expect(classifyDesignStyle(0.1, 0.9)).toBe('venetianBlind');
    expect(classifyDesignStyle(0.1, 0.1)).toBe('russianDoll');
    expect(classifyDesignStyle(0.5, 0.5)).toBe('mixed');
    const doll = idx(`<xs:element name="a"><xs:complexType><xs:sequence>
      <xs:element name="b"><xs:complexType><xs:sequence><xs:element name="c" type="xs:string"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="d" type="xs:string"/></xs:sequence></xs:complexType></xs:element>`);
    const s = buildXsdOverview(doll, buildLayerMap(doll)).style;
    expect(s.style).toBe('russianDoll');
    expect(s.localElements).toBe(3);
    expect(s.anonymousComplexTypes).toBe(2);
  });
});
