import { describe, expect, it } from 'vitest';
import { buildXsdCompletionSchema } from './index';

const XS = 'xmlns:xs="http://www.w3.org/2001/XMLSchema"';
const wrap = (body: string) => `<xs:schema ${XS}>${body}</xs:schema>`;

function schemaOf(xsd: string, extra: string[] = []) {
  const r = buildXsdCompletionSchema(xsd, { additionalSchemas: extra });
  if (!r.ok) throw new Error(r.reason);
  return r.schema;
}
const find = (s: ReturnType<typeof schemaOf>, name: string) => {
  const e = s.elements.find((x) => x.name === name);
  if (e === undefined) throw new Error(`no ${name}`);
  return e;
};

describe('buildXsdCompletionSchema', () => {
  it('flattens content models into children and attributes with enumerations', () => {
    const s = schemaOf(
      wrap(`<xs:element name="book"><xs:complexType>
        <xs:sequence><xs:element name="title" type="xs:string"/>
          <xs:choice><xs:element name="a"/><xs:element name="b"/></xs:choice></xs:sequence>
        <xs:attribute name="id" type="xs:ID" use="required"/>
        <xs:attribute name="state"><xs:simpleType><xs:restriction base="xs:string">
          <xs:enumeration value="draft"/><xs:enumeration value="final"/></xs:restriction></xs:simpleType></xs:attribute>
        <xs:attribute name="flag" type="xs:boolean"/>
        <xs:attribute name="gone" use="prohibited"/>
      </xs:complexType></xs:element>`),
    );
    expect(s.roots).toEqual(['book']);
    const book = find(s, 'book');
    expect(book.children).toEqual(['a', 'b', 'title']);
    expect(book.attributes.map((a) => a.name)).toEqual(['flag', 'id', 'state']);
    expect(book.attributes.find((a) => a.name === 'id')?.required).toBe(true);
    expect(book.attributes.find((a) => a.name === 'state')?.values).toEqual(['draft', 'final']);
    expect(book.attributes.find((a) => a.name === 'flag')?.values).toEqual(['true', 'false']);
    expect(find(s, 'title').children).toEqual([]);
  });

  it('expands named types, extension bases, groups, attribute groups, and element refs', () => {
    const s = schemaOf(
      wrap(`
      <xs:element name="root" type="Derived"/>
      <xs:element name="shared" type="xs:string"/>
      <xs:complexType name="Base"><xs:sequence><xs:element ref="shared"/></xs:sequence><xs:attribute name="b"/></xs:complexType>
      <xs:complexType name="Derived"><xs:complexContent><xs:extension base="Base">
        <xs:sequence><xs:group ref="G"/></xs:sequence><xs:attributeGroup ref="AG"/></xs:extension></xs:complexContent></xs:complexType>
      <xs:group name="G"><xs:sequence><xs:element name="g1"/></xs:sequence></xs:group>
      <xs:attributeGroup name="AG"><xs:attribute name="ag1"/></xs:attributeGroup>`),
    );
    const root = find(s, 'root');
    expect(root.children).toEqual(['g1', 'shared']);
    expect(root.attributes.map((a) => a.name)).toEqual(['ag1', 'b']);
    expect(s.roots).toEqual(['root', 'shared']);
  });

  it('survives recursion, merges additional schemas, and reports errors', () => {
    const rec = schemaOf(
      wrap(
        `<xs:element name="node" type="N"/><xs:complexType name="N"><xs:sequence><xs:element name="node" type="N"/></xs:sequence></xs:complexType>`,
      ),
    );
    expect(find(rec, 'node').children).toEqual(['node']);
    const merged = schemaOf(wrap('<xs:element name="doc" type="T"/>'), [
      wrap(
        '<xs:complexType name="T"><xs:sequence><xs:element name="p"/></xs:sequence></xs:complexType>',
      ),
      '<broken',
    ]);
    expect(find(merged, 'doc').children).toEqual(['p']);
    expect(buildXsdCompletionSchema('')).toEqual({ ok: false, reason: 'empty' });
    expect(buildXsdCompletionSchema('<a>')).toEqual({ ok: false, reason: 'not-well-formed' });
    expect(buildXsdCompletionSchema('<a/>')).toEqual({ ok: false, reason: 'not-schema' });
  });
});
