import { describe, expect, it } from 'vitest';
import {
  buildXsdIndex,
  groupNamesByWord,
  renderXsdModel,
  splitNameWords,
  type XsdIndex,
} from './xsdIndex';

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:attributeGroup name="core">
    <xs:attribute name="eId" type="xs:ID"/>
    <xs:attribute name="lang" type="xs:language" default="en"/>
  </xs:attributeGroup>
  <xs:simpleType name="Status">
    <xs:annotation><xs:documentation>State.</xs:documentation></xs:annotation>
    <xs:restriction base="xs:string"><xs:enumeration value="open"/><xs:enumeration value="closed"/></xs:restriction>
  </xs:simpleType>
  <xs:group name="inlines">
    <xs:choice><xs:element name="b" type="xs:string"/><xs:element name="i" type="xs:string"/></xs:choice>
  </xs:group>
  <xs:complexType name="Base">
    <xs:sequence><xs:element name="head" type="xs:string"/></xs:sequence>
    <xs:attributeGroup ref="core"/>
    <xs:attribute name="status" type="Status" use="required"/>
  </xs:complexType>
  <xs:complexType name="Derived">
    <xs:complexContent><xs:extension base="Base">
      <xs:sequence>
        <xs:group ref="inlines" minOccurs="0" maxOccurs="unbounded"/>
        <xs:element ref="note" minOccurs="0"/>
      </xs:sequence>
      <xs:attribute name="extra" type="xs:int"/>
    </xs:extension></xs:complexContent>
  </xs:complexType>
  <xs:element name="doc" type="Derived"/>
  <xs:element name="note" type="xs:string"/>
  <xs:element name="Note" type="Base"/>
</xs:schema>`;

function index(): XsdIndex {
  const r = buildXsdIndex(XSD);
  if (!r.ok) throw new Error(r.reason);
  return r.index;
}

describe('buildXsdIndex', () => {
  it('rejects non-schema input', () => {
    expect(buildXsdIndex('')).toEqual({ ok: false, reason: 'empty' });
    expect(buildXsdIndex('<a>')).toEqual({ ok: false, reason: 'not-well-formed' });
    expect(buildXsdIndex('<a/>')).toEqual({ ok: false, reason: 'not-schema' });
    expect(buildXsdIndex('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>')).toEqual({
      ok: false,
      reason: 'no-elements',
    });
  });

  it('indexes every global declaration with kind, line, and documentation', () => {
    const i = index();
    expect(i.decls.map((d) => d.key)).toEqual([
      'element:doc',
      'element:note',
      'element:Note',
      'complexType:Base',
      'complexType:Derived',
      'simpleType:Status',
      'group:inlines',
      'attributeGroup:core',
    ]);
    expect(i.byKey.get('simpleType:Status')?.documentation).toBe('State.');
    expect(i.byKey.get('element:doc')?.line).toBe(
      XSD.slice(0, XSD.indexOf('<xs:element name="doc"')).split('\n').length,
    );
  });

  it('renders content models as expressions', () => {
    const i = index();
    expect(i.byKey.get('complexType:Derived')?.modelText).toBe('(‹inlines›*, note?)');
    expect(i.byKey.get('group:inlines')?.modelText).toBe('(b | i)');
    expect(i.byKey.get('complexType:Base')?.modelText).toBe('head');
    expect(
      renderXsdModel({
        kind: 'all',
        min: '1',
        max: '1',
        items: [{ kind: 'any', namespace: '##any', processContents: 'strict', min: '0', max: '3' }],
      }),
    ).toBe('all(any{0,3})');
  });

  it('computes effective children (groups and extension base) and attributes with origins', () => {
    const d = index().byKey.get('complexType:Derived');
    expect(d?.children.map((c) => `${c.name}:${c.min}..${c.max}`)).toEqual([
      'head:1..1',
      'b:0..unbounded',
      'i:0..unbounded',
      'note:0..1',
    ]);
    expect(d?.attributes.map((a) => `${a.name}/${a.origin.kind}`)).toEqual([
      'extra/own',
      'eId/group',
      'lang/group',
      'status/base',
    ]);
    const status = d?.attributes.find((a) => a.name === 'status');
    expect(status?.required).toBe(true);
    expect(status?.facets?.map((f) => f.value)).toEqual(['open', 'closed']);
  });

  it('records usage back references and derivation', () => {
    const i = index();
    expect(i.byKey.get('complexType:Base')?.usedBy.map((u) => `${u.role}@${u.fromKey}`)).toEqual([
      'type@element:Note',
      'base@complexType:Derived',
    ]);
    expect(i.byKey.get('complexType:Base')?.derived).toEqual(['complexType:Derived']);
    expect(i.byKey.get('simpleType:Status')?.usedBy[0]).toMatchObject({
      role: 'attributeType',
      via: 'status',
      fromKey: 'complexType:Base',
    });
    expect(i.byKey.get('element:note')?.usedBy[0]).toMatchObject({
      role: 'ref',
      fromKey: 'complexType:Derived',
    });
    expect(i.byKey.get('attributeGroup:core')?.usedBy[0]?.role).toBe('attributeGroup');
  });

  it('builds name-level indexes (children, parents, attributes, type variants)', () => {
    const i = index();
    expect(i.elementNames.get('doc')?.children).toEqual(['b', 'head', 'i', 'note']);
    expect(i.elementNames.get('note')?.parents).toEqual(['doc']);
    expect(i.elementNames.get('b')?.parents).toEqual(['doc']);
    expect(i.elementNames.get('head')?.parents).toEqual(['doc', 'Note']);
    expect(i.attributeNames.get('eId')?.elements).toEqual(['doc', 'Note']);
    expect(i.attributeNames.get('extra')?.elements).toEqual(['doc']);
  });

  it('merges additional schema documents without source lines', () => {
    const main = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="a" type="T"/></xs:schema>`;
    const other = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:complexType name="T"><xs:sequence><xs:element name="b" type="xs:string"/></xs:sequence></xs:complexType></xs:schema>`;
    const r = buildXsdIndex(main, { additionalSchemas: [other] });
    if (!r.ok) throw new Error('failed');
    expect(r.index.byKey.get('complexType:T')?.inMain).toBe(false);
    expect(r.index.byKey.get('complexType:T')?.line).toBeUndefined();
    expect(r.index.byKey.get('element:a')?.children.map((c) => c.name)).toEqual(['b']);
  });

  it('survives recursive types and groups', () => {
    const r = buildXsdIndex(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="n" type="N"/>
      <xs:complexType name="N"><xs:sequence><xs:element name="n" type="N" minOccurs="0"/><xs:group ref="g"/></xs:sequence></xs:complexType>
      <xs:group name="g"><xs:sequence><xs:group ref="g" minOccurs="0"/></xs:sequence></xs:group>
    </xs:schema>`);
    expect(r.ok).toBe(true);
  });
});

describe('name helpers', () => {
  it('splits names into words and groups them', () => {
    expect(splitNameWords('purchaseOrderLine_ID')).toEqual(['purchase', 'order', 'line', 'id']);
    expect(splitNameWords('FRBRWork')).toEqual(['frbr', 'work']);
    const g = groupNamesByWord(['hcontainer', 'docTitle', 'docDate', 'noteRef']);
    expect(g[0]).toEqual({ word: 'doc', names: ['docDate', 'docTitle'] });
  });
});
