import { describe, expect, it } from 'vitest';
import { compareXsdDecls, findSimilarDecls } from './xsdCompare';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:simpleType name="S1"><xs:restriction base="xs:string"><xs:maxLength value="5"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="S2"><xs:restriction base="xs:string"><xs:maxLength value="9"/><xs:pattern value="[a-z]+"/></xs:restriction></xs:simpleType>
  <xs:complexType name="A">
    <xs:sequence>
      <xs:element name="title" type="xs:string"/>
      <xs:element name="date" type="xs:date" minOccurs="0"/>
      <xs:element name="body" type="xs:string"/>
    </xs:sequence>
    <xs:attribute name="id" type="xs:ID" use="required"/>
    <xs:attribute name="lang" type="xs:language"/>
  </xs:complexType>
  <xs:complexType name="B">
    <xs:sequence>
      <xs:element name="title" type="xs:string"/>
      <xs:element name="date" type="xs:dateTime" minOccurs="0"/>
      <xs:element name="body" type="xs:string"/>
      <xs:element name="extra" type="xs:string"/>
    </xs:sequence>
    <xs:attribute name="id" type="xs:ID"/>
    <xs:attribute name="lang" type="xs:language"/>
  </xs:complexType>
  <xs:complexType name="C"><xs:complexContent><xs:extension base="A"><xs:sequence><xs:element name="more" type="xs:string"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType>
  <xs:complexType name="Z"><xs:sequence><xs:element name="q" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:element name="root" type="A"/>
</xs:schema>`;

function index(): XsdIndex {
  const r = buildXsdIndex(XSD);
  if (!r.ok) throw new Error(r.reason);
  return r.index;
}

describe('compareXsdDecls', () => {
  it('classifies children and attributes as same, differing, or one-sided', () => {
    const i = index();
    const c = compareXsdDecls(
      i.byKey.get('complexType:A') as never,
      i.byKey.get('complexType:B') as never,
    );
    const by = (rows: typeof c.children) => Object.fromEntries(rows.map((r) => [r.name, r.status]));
    expect(by(c.children)).toEqual({
      body: 'same',
      date: 'differs',
      extra: 'onlyB',
      title: 'same',
    });
    expect(by(c.attributes)).toEqual({ id: 'differs', lang: 'same' });
    expect(c.counts).toEqual({ same: 3, differs: 2, onlyA: 0, onlyB: 1 });
    expect(c.modelA).toBe('(title, date?, body)');
    expect(c.children.find((r) => r.name === 'date')?.a?.type).toBe('xs:date');
    expect(c.attributes.find((r) => r.name === 'id')?.a?.use).toBe('required');
  });

  it('compares simple type facets', () => {
    const i = index();
    const c = compareXsdDecls(
      i.byKey.get('simpleType:S1') as never,
      i.byKey.get('simpleType:S2') as never,
    );
    expect(c.facets.map((r) => `${r.name}:${r.status}`)).toEqual([
      'maxLength:differs',
      'pattern:onlyB',
    ]);
  });
});

describe('findSimilarDecls', () => {
  it('finds similar unrelated types and skips derived pairs (A~C) and small types (Z)', () => {
    const pairs = findSimilarDecls(index());
    expect(pairs.map((p) => `${p.a}~${p.b}`)).toEqual([
      'complexType:A~complexType:B',
      'complexType:B~complexType:C',
    ]);
    expect(pairs[0]?.similarity).toBeCloseTo(5 / 6);
    expect(pairs[0]).toMatchObject({ common: 5, onlyA: 0, onlyB: 1 });
    expect(findSimilarDecls(index(), { minSimilarity: 0.95 })).toEqual([]);
  });
});
