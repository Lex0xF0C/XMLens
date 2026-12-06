import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { compareExtensionPoints, extensionImpact, findExtensionPoints } from './xsdExtension';

const idx = (body: string): XsdIndex => {
  const r = buildXsdIndex(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`,
  );
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

const BASE = `
  <xs:element name="doc" type="DocType"/>
  <xs:complexType name="DocType"><xs:sequence>
    <xs:element name="title" type="xs:string"/>
    <xs:any namespace="##other" processContents="lax" minOccurs="0" maxOccurs="unbounded"/>
    <xs:element ref="ext" minOccurs="0"/>
  </xs:sequence><xs:anyAttribute namespace="##other" processContents="skip"/></xs:complexType>
  <xs:element name="ext"><xs:complexType><xs:sequence><xs:any processContents="lax"/></xs:sequence>
    <xs:attribute name="name" use="required" type="xs:string"/></xs:complexType></xs:element>
  <xs:element name="free"/>
  <xs:element name="plain" type="xs:string"/>`;
const CLOSED = BASE.replace(/<xs:any namespace[^>]*\/>/, '').replace(
  /<xs:anyAttribute[^>]*\/>/,
  '',
);

describe('findExtensionPoints', () => {
  const pts = findExtensionPoints(idx(BASE));
  const by = new Map(pts.map((p) => [p.key, p] as const));

  it('lists wildcards with namespace and processContents', () => {
    const doc = by.get('complexType:DocType');
    expect(doc?.paths).toContainEqual({ kind: 'anyElement', detail: '##other, lax' });
    expect(doc?.paths).toContainEqual({ kind: 'anyAttribute', detail: '##other, skip' });
  });

  it('flags generic named elements and untyped content, and ignores closed declarations', () => {
    expect(by.get('complexType:DocType')?.paths).toContainEqual({
      kind: 'genericElement',
      detail: 'ext',
    });
    expect(by.get('element:free')?.paths).toEqual([{ kind: 'anyContent', detail: 'xs:anyType' }]);
    expect(by.has('element:plain')).toBe(false);
  });

  it('is empty for a schema without extension points', () => {
    expect(findExtensionPoints(idx('<xs:element name="a" type="xs:string"/>'))).toEqual([]);
  });
});

describe('compareExtensionPoints', () => {
  it('shows the paths a derived schema closes', () => {
    const rows = compareExtensionPoints([
      { label: 'base', index: idx(BASE) },
      { label: 'profile', index: idx(CLOSED) },
    ]);
    const doc = rows.find((r) => r.key === 'complexType:DocType');
    expect(doc?.closed[0]?.map((p) => p.kind)).toEqual(['anyElement', 'anyAttribute']);
    expect(doc?.opened[0]).toEqual([]);
    expect(doc?.cells[1]?.present).toBe(true);
  });

  it('marks declarations missing from a column and supports three columns', () => {
    const rows = compareExtensionPoints([
      { label: 'a', index: idx(BASE) },
      { label: 'b', index: idx('<xs:element name="other" type="xs:string"/>') },
      { label: 'c', index: idx(BASE) },
    ]);
    const doc = rows.find((r) => r.key === 'complexType:DocType');
    expect(doc?.cells.map((c) => c.present)).toEqual([true, false, true]);
    expect(doc?.closed).toHaveLength(2);
    expect(doc?.closed[1]).toEqual([]);
  });
});

describe('extensionImpact', () => {
  it('lists declarations that include the selected one', () => {
    const r = extensionImpact(idx(BASE), 'complexType:DocType');
    expect(r.affected.map((a) => a.key)).toEqual(['element:doc']);
  });
});
