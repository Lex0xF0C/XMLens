import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { diffXsdVersions } from './xsdVersionDiff';

const wrap = (body: string, ns = 'urn:t'): string =>
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${ns}">${body}</xs:schema>`;

const idx = (xsd: string): XsdIndex => {
  const r = buildXsdIndex(xsd);
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

const V1 = wrap(`
  <xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:maxLength value="5"/></xs:restriction></xs:simpleType>
  <xs:complexType name="Item">
    <xs:annotation><xs:documentation>An item.</xs:documentation></xs:annotation>
    <xs:sequence>
      <xs:element name="title" type="xs:string"/>
      <xs:element name="old" type="xs:string"/>
    </xs:sequence>
    <xs:attribute name="id" type="xs:ID"/>
  </xs:complexType>
  <xs:complexType name="Gone"><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:element name="root" type="Item"/>`);

const V2 = wrap(`
  <xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:maxLength value="8"/></xs:restriction></xs:simpleType>
  <xs:complexType name="Item">
    <xs:annotation><xs:documentation>An   item,
      reworded.</xs:documentation></xs:annotation>
    <xs:sequence>
      <xs:element name="title" type="xs:token"/>
      <xs:element name="added" type="xs:string"/>
    </xs:sequence>
    <xs:attribute name="id" type="xs:ID" use="required"/>
  </xs:complexType>
  <xs:complexType name="Fresh"><xs:sequence><xs:element name="y" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:element name="root" type="Item"/>`);

describe('diffXsdVersions', () => {
  const diff = diffXsdVersions(idx(V1), idx(V2));
  const find = (key: string) => diff.entries.find((e) => e.key === key);

  it('reports added, removed, and changed declarations with counts', () => {
    expect(find('complexType:Gone')?.status).toBe('removed');
    expect(find('complexType:Fresh')?.status).toBe('added');
    expect(find('complexType:Item')?.status).toBe('changed');
    expect(find('element:root')).toBeUndefined();
    expect(diff.counts).toEqual({ added: 1, removed: 1, changed: 2, unchanged: 1 });
  });

  it('lists description, member, and restriction changes', () => {
    const item = find('complexType:Item');
    expect(item?.fields.map((f) => f.field)).toContain('documentation');
    expect(item?.fields.find((f) => f.field === 'documentation')?.after).toBe('An item, reworded.');
    const members = item?.members.map((m) => `${m.section}:${m.row.name}:${m.row.status}`);
    expect(members).toContain('children:old:onlyA');
    expect(members).toContain('children:added:onlyB');
    expect(members).toContain('children:title:differs');
    expect(members).toContain('attributes:id:differs');
    const code = find('simpleType:Code');
    expect(code?.members[0]?.row.name).toBe('maxLength');
  });

  it('ignores whitespace-only description changes and reports no namespace change', () => {
    const a = idx(
      wrap(
        `<xs:element name="e" type="xs:string"><xs:annotation><xs:documentation>A  b</xs:documentation></xs:annotation></xs:element>`,
      ),
    );
    const b = idx(
      wrap(`<xs:element name="e" type="xs:string"><xs:annotation><xs:documentation>A b
    </xs:documentation></xs:annotation></xs:element>`),
    );
    const d = diffXsdVersions(a, b);
    expect(d.entries).toEqual([]);
    expect(d.namespace).toBeUndefined();
  });

  it('flags a target namespace change', () => {
    const d = diffXsdVersions(
      idx(wrap('<xs:element name="e" type="xs:string"/>', 'urn:a')),
      idx(wrap('<xs:element name="e" type="xs:string"/>', 'urn:b')),
    );
    expect(d.namespace).toEqual({ before: 'urn:a', after: 'urn:b' });
  });
});

describe('same target namespace', () => {
  it('is reported when both versions share a non-empty namespace', () => {
    const a = idx(wrap('<xs:element name="e" type="xs:string"/>', 'urn:same'));
    const b = idx(wrap('<xs:element name="e" type="xs:string"/>', 'urn:same'));
    expect(diffXsdVersions(a, b).sameNamespace).toBe('urn:same');
    const c = idx(wrap('<xs:element name="e" type="xs:string"/>', 'urn:other'));
    expect(diffXsdVersions(a, c).sameNamespace).toBeUndefined();
    const none = idx(wrap('<xs:element name="e" type="xs:string"/>', ''));
    expect(diffXsdVersions(none, none).sameNamespace).toBeUndefined();
  });
});
