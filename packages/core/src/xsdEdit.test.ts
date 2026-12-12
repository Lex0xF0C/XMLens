import { describe, expect, it } from 'vitest';
import {
  extractType,
  listEditableParticles,
  renameDeclaration,
  setOccurs,
  toggleCompositor,
  type EditResult,
} from './xsdEdit';

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:t" targetNamespace="urn:t">
  <!-- keep me -->
  <xs:element name="doc" type="t:DocType"/>
  <xs:complexType name="DocType">
    <xs:sequence>
      <xs:element name="head" type="xs:string"/>
      <xs:element name="meta">
        <xs:complexType>
          <xs:attribute name="v" type="t:Code"/>
        </xs:complexType>
      </xs:element>
      <xs:element ref="t:p" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>
  <xs:complexType name="Sub"><xs:complexContent><xs:extension base="t:DocType"/></xs:complexContent></xs:complexType>
  <xs:simpleType name="Code"><xs:restriction base="xs:token"/></xs:simpleType>
  <xs:simpleType name="Codes"><xs:union memberTypes="t:Code xs:int"/></xs:simpleType>
  <xs:element name="p" type="xs:string"/>
</xs:schema>`;

const ok = (r: EditResult): string => {
  if (!r.ok) throw new Error(r.reason);
  return r.text;
};

describe('renameDeclaration', () => {
  it('renames a type and every reference, keeping the rest of the text', () => {
    const out = ok(renameDeclaration(XSD, 'simpleType', 'Code', 'CodeValue'));
    expect(out).toContain('<xs:simpleType name="CodeValue">');
    expect(out).toContain('type="t:CodeValue"');
    expect(out).toContain('memberTypes="t:CodeValue xs:int"');
    expect(out).toContain('<!-- keep me -->');
    expect(out.length).toBe(XSD.length + 5 * 3);
  });

  it('renames elements (ref) and complex types (type, base)', () => {
    const e = ok(renameDeclaration(XSD, 'element', 'p', 'para'));
    expect(e).toContain('ref="t:para"');
    expect(e).toContain('<xs:element name="para"');
    const c = ok(renameDeclaration(XSD, 'complexType', 'DocType', 'Document'));
    expect(c).toContain('type="t:Document"');
    expect(c).toContain('base="t:Document"');
  });

  it('refuses invalid or taken names and unknown declarations', () => {
    expect(renameDeclaration(XSD, 'simpleType', 'Code', '1x')).toEqual({
      ok: false,
      reason: 'invalid-name',
    });
    expect(renameDeclaration(XSD, 'simpleType', 'Code', 'DocType')).toEqual({
      ok: false,
      reason: 'name-taken',
    });
    expect(renameDeclaration(XSD, 'group', 'nope', 'x')).toEqual({
      ok: false,
      reason: 'not-found',
    });
  });
});

describe('particles, occurrences, and compositors', () => {
  const parts = listEditableParticles(XSD, 'complexType', 'DocType');
  if (typeof parts === 'string') throw new Error(parts);

  it('lists the particles of a declaration', () => {
    expect(parts.map((p) => `${p.kind}:${p.name ?? ''}`)).toEqual([
      'sequence:',
      'element:head',
      'element:meta',
      'element:t:p',
    ]);
    expect(parts[2]?.anonymousType).toBe(true);
    expect(parts[3]).toMatchObject({ ref: true, max: 'unbounded', depth: 1 });
    expect(parts[1]?.line).toBe(6);
  });

  it('sets and removes occurrence attributes', () => {
    const head = parts[1]?.offset ?? -1;
    const out = ok(setOccurs(XSD, head, '0', '3'));
    expect(out).toContain('<xs:element minOccurs="0" maxOccurs="3" name="head"');
    const p = parts[3]?.offset ?? -1;
    expect(ok(setOccurs(XSD, p, '1', '1'))).toContain('<xs:element ref="t:p"/>');
    expect(setOccurs(XSD, head, '2', '1')).toEqual({ ok: false, reason: 'invalid-occurs' });
  });

  it('toggles a sequence into a choice and back', () => {
    const seq = parts[0]?.offset ?? -1;
    const choice = ok(toggleCompositor(XSD, seq));
    expect(choice).toContain('<xs:choice>');
    expect(choice).toContain('</xs:choice>');
    expect(ok(toggleCompositor(choice, seq))).toBe(XSD);
    expect(toggleCompositor(XSD, parts[1]?.offset ?? -1)).toEqual({
      ok: false,
      reason: 'not-compositor',
    });
  });
});

describe('extractType', () => {
  it('moves an inline type to a named global type', () => {
    const parts = listEditableParticles(XSD, 'complexType', 'DocType');
    if (typeof parts === 'string') throw new Error(parts);
    const meta = parts[2]?.offset ?? -1;
    const out = ok(extractType(XSD, meta, 'MetaType'));
    expect(out).toContain('<xs:element name="meta" type="t:MetaType"/>');
    expect(out).toContain(
      '  <xs:complexType name="MetaType">\n    <xs:attribute name="v" type="t:Code"/>\n  </xs:complexType>\n</xs:schema>',
    );
    expect(extractType(XSD, meta, 'Code')).toEqual({ ok: false, reason: 'name-taken' });
    expect(extractType(XSD, parts[1]?.offset ?? -1, 'X')).toEqual({
      ok: false,
      reason: 'no-anonymous-type',
    });
  });
});
