import { describe, expect, it } from 'vitest';
import { buildXsdIndex } from './xsdIndex';
import { listEnumerationTypes, reconcileVocabulary, scanAttributeValues } from './xsdVocabulary';

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:simpleType name="Level"><xs:restriction base="xs:string">
    <xs:enumeration value="low"/><xs:enumeration value="mid"/><xs:enumeration value="high"/>
  </xs:restriction></xs:simpleType>
  <xs:simpleType name="Plain"><xs:restriction base="xs:string"><xs:maxLength value="3"/></xs:restriction></xs:simpleType>
  <xs:complexType name="Item"><xs:attribute name="level" type="Level"/></xs:complexType>
  <xs:element name="item" type="Item"/>
</xs:schema>`;
const index = (() => {
  const r = buildXsdIndex(XSD);
  if (!r.ok) throw new Error(r.reason);
  return r.index;
})();

describe('listEnumerationTypes', () => {
  it('lists enumerations with the attributes typed by them', () => {
    const t = listEnumerationTypes(index);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({
      name: 'Level',
      values: ['low', 'mid', 'high'],
      attributes: ['level'],
    });
  });
});

describe('scanAttributeValues and reconcileVocabulary', () => {
  const docs = [
    '<r><item level="low"/><item level="low"/><item level="extreme"/></r>',
    '<r><item level="mid"/></r>',
    '<r><item',
  ];
  const scan = scanAttributeValues(docs, new Set(['level']));

  it('counts values and skips documents that are not well-formed', () => {
    expect(scan.scanned).toBe(2);
    expect(scan.skipped).toBe(1);
    expect(scan.usage.get('level')?.get('low')).toBe(2);
  });

  it('shows enumerated values never used and used values that are not listed', () => {
    const [r] = reconcileVocabulary(listEnumerationTypes(index), scan.usage);
    expect(r?.values).toEqual([
      { value: 'low', count: 2 },
      { value: 'mid', count: 1 },
      { value: 'high', count: 0 },
    ]);
    expect(r?.notListed).toEqual([{ value: 'extreme', count: 1 }]);
  });

  it('handles no documents and no enumerations', () => {
    const [r] = reconcileVocabulary(
      listEnumerationTypes(index),
      scanAttributeValues([], new Set(['level'])).usage,
    );
    expect(r?.values.every((v) => v.count === 0)).toBe(true);
    const none = buildXsdIndex(XSD.replace(/<xs:enumeration[^>]*>/g, ''));
    if (none.ok) expect(listEnumerationTypes(none.index)).toEqual([]);
  });
});
