import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { analyzeReachability, suggestRootElements } from './xsdReach';

const idx = (body: string): XsdIndex => {
  const r = buildXsdIndex(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`,
  );
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

const SCHEMA = `
  <xs:element name="doc" type="DocType"/>
  <xs:complexType name="DocType"><xs:sequence>
    <xs:element ref="item" maxOccurs="unbounded"/>
    <xs:group ref="extras"/>
  </xs:sequence><xs:attributeGroup ref="common"/></xs:complexType>
  <xs:element name="item" type="BaseItem"/>
  <xs:complexType name="BaseItem"><xs:sequence><xs:element name="v" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:complexType name="ProfileItem"><xs:sequence><xs:element name="v" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:group name="extras"><xs:sequence><xs:element name="note" type="xs:string" minOccurs="0"/></xs:sequence></xs:group>
  <xs:attributeGroup name="common"><xs:attribute name="id" type="xs:string"/></xs:attributeGroup>
  <xs:element name="removed" type="RemovedType"/>
  <xs:complexType name="RemovedType"><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:element name="head" type="xs:string"/>
  <xs:element name="member" substitutionGroup="head" type="xs:string"/>
  <xs:group name="loose"><xs:sequence><xs:element name="y" type="xs:string"/></xs:sequence></xs:group>`;

describe('analyzeReachability', () => {
  const index = idx(SCHEMA);

  it('follows types, references, groups, and attribute groups from the root', () => {
    const r = analyzeReachability(index, ['doc']);
    const names = r.unreachable.map((i) => i.key);
    expect(names).not.toContain('complexType:DocType');
    expect(names).not.toContain('element:item');
    expect(names).not.toContain('group:extras');
    expect(names).not.toContain('attributeGroup:common');
    expect(names).toContain('element:removed');
    expect(names).toContain('group:loose');
  });

  it('separates declarations nothing refers to from those that only unreachable ones use', () => {
    const r = analyzeReachability(index, ['doc']);
    const by = new Map(r.unreachable.map((i) => [i.key, i] as const));
    expect(by.get('element:removed')?.category).toBe('orphan');
    expect(by.get('complexType:RemovedType')?.category).toBe('dependsOnUnreachable');
    expect(by.get('complexType:RemovedType')?.referencedBy).toEqual(['element:removed']);
  });

  it('reaches substitution members through a reached head', () => {
    const withHead = idx(
      SCHEMA.replace('<xs:element ref="item"', '<xs:element ref="head"/><xs:element ref="item"'),
    );
    const r = analyzeReachability(withHead, ['doc']);
    expect(r.unreachable.map((i) => i.key)).not.toContain('element:member');
    expect(analyzeReachability(index, ['doc']).unreachable.map((i) => i.key)).toContain(
      'element:member',
    );
  });

  it('lists a type that no declaration uses, even when it is defined', () => {
    const r = analyzeReachability(index, ['doc']);
    expect(r.unusedTypes.map((t) => t.name)).toContain('ProfileItem');
    expect(r.unusedTypes.map((t) => t.name)).not.toContain('BaseItem');
  });

  it('flags a type used only as a base', () => {
    const i = idx(`<xs:element name="e" type="D"/>
      <xs:complexType name="B"><xs:sequence/></xs:complexType>
      <xs:complexType name="D"><xs:complexContent><xs:extension base="B"/></xs:complexContent></xs:complexType>`);
    const t = analyzeReachability(i, ['e']).unusedTypes.find((x) => x.name === 'B');
    expect(t?.usedAsBase).toBe(true);
    expect(t?.derivedKeys).toEqual(['complexType:D']);
  });

  it('accepts several roots, reports unknown roots, and lists nothing without roots', () => {
    const r = analyzeReachability(index, ['doc', 'removed', 'nope']);
    expect(r.unknownRoots).toEqual(['nope']);
    expect(r.roots).toEqual(['element:doc', 'element:removed']);
    expect(r.unreachable.map((i) => i.key)).not.toContain('complexType:RemovedType');
    expect(analyzeReachability(index, []).unreachable).toEqual([]);
  });

  it('suggests unreferenced global elements as roots', () => {
    expect(suggestRootElements(index)).toEqual(['doc', 'member', 'removed']);
  });

  it('caps the lists', () => {
    const r = analyzeReachability(index, ['doc'], { maxItems: 1 });
    expect(r.unreachable).toHaveLength(1);
    expect(r.truncated).toBe(true);
  });
});
