import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { compareUsage, pairKey, scanInstanceStructure } from './xsdUsage';
import { buildDataTypeMap, exampleForPattern } from './xsdDataTypes';

const idx = (body: string): XsdIndex => {
  const r = buildXsdIndex(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`,
  );
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

const SCHEMA = idx(`
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element name="title" type="xs:string" minOccurs="0"/>
    <xs:element name="item" type="xs:string" maxOccurs="unbounded"/>
    <xs:element name="note" type="xs:string" minOccurs="0" maxOccurs="2"/>
    <xs:element name="extra" type="xs:string" minOccurs="0"/>
  </xs:sequence></xs:complexType></xs:element>`);

const DOCS = [
  '<doc xmlns="urn:t"><title/><item/><note/><note/><note/></doc>',
  '<doc xmlns="urn:t"><title/><item/><bogus/></doc>',
  '<doc><unclosed></doc>',
];

describe('scanInstanceStructure', () => {
  it('counts names, documents, and per-parent maxima', () => {
    const u = scanInstanceStructure(DOCS);
    expect(u.scanned).toBe(2);
    expect(u.skipped).toBe(1);
    expect(u.elements.get('item')).toEqual({ count: 2, docs: 2 });
    expect(u.pairs.get(pairKey('doc', 'note'))).toEqual({ count: 3, parents: 1, maxPerParent: 3 });
    expect(u.roots.get('doc')).toBe(2);
  });
});

describe('compareUsage', () => {
  const c = compareUsage(SCHEMA, scanInstanceStructure(DOCS));
  const finding = (child: string) => c.rows.find((r) => r.parent === 'doc' && r.child === child);

  it('reports the gap between what is allowed and what is used', () => {
    expect(finding('bogus')?.finding).toBe('notDeclared');
    expect(finding('note')?.finding).toBe('exceedsMax');
    expect(finding('extra')?.finding).toBe('unused');
    expect(finding('item')?.finding).toBe('neverMoreThanOne');
    expect(finding('title')).toMatchObject({
      finding: 'alwaysPresent',
      presentIn: 2,
      parentCount: 2,
    });
    expect(c.rows[0]?.finding).toBe('notDeclared');
  });

  it('lists unused and undeclared names', () => {
    expect(c.unusedNames).toEqual(['extra']);
    expect(c.undeclaredNames).toEqual(['bogus']);
  });
});

describe('buildDataTypeMap', () => {
  const index = idx(`
    <xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{2}-\\d{3}"/></xs:restriction></xs:simpleType>
    <xs:simpleType name="ShortCode"><xs:restriction base="Code"><xs:maxLength value="6"/></xs:restriction></xs:simpleType>
    <xs:simpleType name="Size"><xs:restriction base="xs:int"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType>
    <xs:simpleType name="Count"><xs:restriction base="xs:int"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType>
    <xs:simpleType name="Codes"><xs:list itemType="Code"/></xs:simpleType>
    <xs:element name="a"><xs:complexType><xs:attribute name="code" type="Code"/><xs:attribute name="when" type="xs:date"/></xs:complexType></xs:element>
    <xs:element name="b" type="xs:date"/>`);
  const map = buildDataTypeMap(index);

  it('places types under their built-in base and links derivations', () => {
    expect(map.groups.find((g) => g.group === 'string')?.keys).toEqual(['simpleType:Code']);
    expect(map.groups.find((g) => g.group === 'int')?.keys).toEqual([
      'simpleType:Count',
      'simpleType:Size',
    ]);
    expect(map.groups.find((g) => g.group === 'list')?.keys).toEqual(['simpleType:Codes']);
    expect(map.nodes.get('simpleType:ShortCode')?.parentKey).toBe('simpleType:Code');
    expect(map.nodes.get('simpleType:Code')?.childKeys).toEqual(['simpleType:ShortCode']);
    expect(map.nodes.get('simpleType:Code')?.uses).toBeGreaterThanOrEqual(1);
  });

  it('produces checked example values for patterns', () => {
    const code = map.nodes.get('simpleType:Code');
    expect(code?.example).toBe('AA-000');
    expect(code?.exampleChecked).toBe(true);
  });

  it('groups types with the same base and facets, and built-in uses', () => {
    expect(map.duplicates).toContainEqual(['simpleType:Count', 'simpleType:Size']);
    expect(map.builtinUses.find((b) => b.builtin === 'date')).toEqual({
      builtin: 'date',
      attributes: ['when'],
      elements: ['b'],
    });
  });
});

describe('exampleForPattern', () => {
  it('handles common constructs and gives up on others', () => {
    expect(exampleForPattern('(ab|cd)+x?')).toBe('abx');
    expect(exampleForPattern('[^0-9]{3}')).toBe('aaa');
    expect(exampleForPattern('\\p{Lu}\\d*')).toBe('A0');
    expect(exampleForPattern('[a-z-[aeiou]]')).toBeUndefined();
    expect(exampleForPattern('a{2,}b')).toBe('aab');
  });
});
