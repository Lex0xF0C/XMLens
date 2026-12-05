import { describe, expect, it } from 'vitest';
import { checkWellFormedness } from './wellFormedness';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { generateXsdSample, sampleSimpleValue } from './xsdSample';

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:simpleType name="Status"><xs:restriction base="xs:string"><xs:enumeration value="open"/><xs:enumeration value="closed"/></xs:restriction></xs:simpleType>
  <xs:complexType name="Base">
    <xs:sequence><xs:element name="head" type="xs:string"/></xs:sequence>
    <xs:attribute name="status" type="Status" use="required"/>
    <xs:attribute name="note" type="xs:string"/>
  </xs:complexType>
  <xs:complexType name="Derived">
    <xs:complexContent><xs:extension base="Base">
      <xs:sequence>
        <xs:choice><xs:element name="b" type="xs:int"/><xs:element name="i" type="xs:string"/></xs:choice>
        <xs:element name="opt" type="xs:date" minOccurs="0"/>
        <xs:element name="many" type="xs:string" minOccurs="2" maxOccurs="unbounded"/>
        <xs:element name="empty"><xs:complexType/></xs:element>
        <xs:element ref="leaf"/>
      </xs:sequence>
    </xs:extension></xs:complexContent>
  </xs:complexType>
  <xs:element name="doc" type="Derived"><xs:annotation><xs:documentation>The document.</xs:documentation></xs:annotation></xs:element>
  <xs:element name="leaf" type="xs:boolean"/>
  <xs:element name="tree"><xs:complexType><xs:sequence><xs:element ref="tree" minOccurs="1"/></xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

function index(xsd = XSD): XsdIndex {
  const r = buildXsdIndex(xsd);
  if (!r.ok) throw new Error(r.reason);
  return r.index;
}

describe('generateXsdSample', () => {
  it('emits required parts, first choice, and type-typical values (prefixed globals)', () => {
    const r = generateXsdSample(index(), 'element:doc', {
      includeOptional: false,
      comments: false,
    });
    expect(r?.xml).toBe(
      [
        '<tns:doc xmlns:tns="urn:t" status="open">',
        '  <head>text</head>',
        '  <b>0</b>',
        '  <many>text</many>',
        '  <many>text</many>',
        '  <empty/>',
        '  <tns:leaf>true</tns:leaf>',
        '</tns:doc>',
      ].join('\n'),
    );
    expect(checkWellFormedness(r?.xml ?? '').wellFormed).toBe(true);
  });

  it('adds optional parts and comments on request', () => {
    const r = generateXsdSample(index(), 'element:doc', { includeOptional: true, comments: true });
    expect(r?.xml).toContain('note="text"');
    expect(r?.xml).toContain('<opt>2000-01-01</opt>');
    expect(r?.xml).toContain('<!-- The document. -->');
    expect(r?.xml).toContain('<!-- choice: b | i -->');
    expect(checkWellFormedness(r?.xml ?? '').wellFormed).toBe(true);
  });

  it('uses the default namespace under elementFormDefault="qualified"', () => {
    const r = generateXsdSample(
      index(
        XSD.replace(
          'targetNamespace="urn:t"',
          'targetNamespace="urn:t" elementFormDefault="qualified"',
        ),
      ),
      'element:leaf',
      { includeOptional: false, comments: false },
    );
    expect(r?.xml).toBe('<leaf xmlns="urn:t">true</leaf>');
  });

  it('stops recursive structures and reports truncation', () => {
    const r = generateXsdSample(index(), 'element:tree', {
      includeOptional: false,
      comments: true,
    });
    expect(r?.truncated).toBe(true);
    expect(r?.xml).toContain('nesting limit');
    expect(checkWellFormedness(r?.xml ?? '').wellFormed).toBe(true);
  });

  it('returns undefined for non-element keys', () => {
    expect(
      generateXsdSample(index(), 'complexType:Base', { includeOptional: false, comments: false }),
    ).toBeUndefined();
  });
});

describe('sampleSimpleValue', () => {
  it('prefers the first enumeration, then built-in samples, then length facets', () => {
    expect(sampleSimpleValue('Status', 'xs:string', [{ name: 'enumeration', value: 'open' }])).toBe(
      'open',
    );
    expect(sampleSimpleValue('xs:date', undefined, undefined)).toBe('2000-01-01');
    expect(sampleSimpleValue('T', 'xs:string', [{ name: 'minLength', value: '3' }])).toBe('text');
    expect(sampleSimpleValue('T', 'xs:string', [{ name: 'minLength', value: '6' }])).toBe('aaaaaa');
    expect(sampleSimpleValue('xs:int', undefined, [{ name: 'minInclusive', value: '5' }])).toBe(
      '5',
    );
  });
});
