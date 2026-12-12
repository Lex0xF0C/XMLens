import { describe, expect, it } from 'vitest';
import { buildXsdDiagram, describeXsdDiagram } from './index';

const XS = 'xmlns:xs="http://www.w3.org/2001/XMLSchema"';
const wrap = (body: string, extra = '') =>
  `<xs:schema ${XS} targetNamespace="urn:t" xmlns="urn:t" ${extra}>${body}</xs:schema>`;

function lines(xsd: string, root?: string): string[] {
  const r = buildXsdDiagram(xsd, root === undefined ? {} : { rootElement: root });
  if (!r.ok) throw new Error(r.reason);
  return describeXsdDiagram(r.root);
}

describe('buildXsdDiagram', () => {
  it('expands inline types, compositors, occurrences, and attributes', () => {
    const out = lines(
      wrap(`<xs:element name="book"><xs:complexType>
        <xs:sequence>
          <xs:element name="title" type="xs:string"/>
          <xs:choice minOccurs="0" maxOccurs="unbounded">
            <xs:element name="a" type="xs:int"/><xs:element name="b" type="xs:int"/>
          </xs:choice>
        </xs:sequence>
        <xs:attribute name="id" type="xs:ID" use="required"/>
      </xs:complexType></xs:element>`),
    );
    expect(out).toEqual([
      'book',
      '  sequence (sequence)',
      '    title : xs:string',
      '    choice (choice) [0..unbounded]',
      '      a : xs:int',
      '      b : xs:int',
      '  @id : xs:ID [required]',
    ]);
  });

  it('resolves named types, groups, element refs, and extension bases', () => {
    const out = lines(
      wrap(`
      <xs:element name="root" type="Derived"/>
      <xs:element name="leaf" type="xs:string"/>
      <xs:complexType name="Base"><xs:sequence><xs:element ref="leaf"/></xs:sequence></xs:complexType>
      <xs:complexType name="Derived"><xs:complexContent><xs:extension base="Base">
        <xs:sequence><xs:group ref="G"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType>
      <xs:group name="G"><xs:sequence><xs:element name="g1" type="xs:string"/></xs:sequence></xs:group>`),
    );
    expect(out.join('\n')).toContain('leaf : xs:string');
    expect(out.join('\n')).toContain('g1 : xs:string');
    expect(out.indexOf('    leaf : xs:string')).toBeLessThan(
      out.findIndex((l) => l.includes('g1')),
    );
  });

  it('stops at recursive structures and reports unknown types as external', () => {
    const out = lines(
      wrap(`<xs:element name="node"><xs:complexType><xs:sequence>
        <xs:element ref="node" minOccurs="0"/>
        <xs:element name="x" type="o:Other" xmlns:o="urn:other"/>
      </xs:sequence></xs:complexType></xs:element>`),
    );
    expect(out.some((l) => l.includes('node (recursive) [0..1]'))).toBe(true);
    expect(out.some((l) => l.includes('o:Other (external)'))).toBe(true);
  });

  it('selects the root element and reports errors', () => {
    const xsd = wrap('<xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:int"/>');
    const r = buildXsdDiagram(xsd, { rootElement: 'b' });
    expect(r.ok && r.rootElement).toBe('b');
    expect(r.ok && r.globalElements).toEqual(['a', 'b']);
    expect(buildXsdDiagram(xsd, { rootElement: 'zz' })).toEqual({
      ok: false,
      reason: 'unknown-root',
    });
    expect(buildXsdDiagram('')).toEqual({ ok: false, reason: 'empty' });
    expect(buildXsdDiagram('<a>')).toEqual({ ok: false, reason: 'not-well-formed' });
    expect(buildXsdDiagram('<a/>')).toEqual({ ok: false, reason: 'not-schema' });
    expect(buildXsdDiagram(wrap(''))).toEqual({ ok: false, reason: 'no-elements' });
  });

  it('caps the number of boxes', () => {
    const els = Array.from(
      { length: 50 },
      (_, i) => `<xs:element name="e${i}" type="xs:string"/>`,
    ).join('');
    const xsd = wrap(
      `<xs:element name="r"><xs:complexType><xs:sequence>${els}</xs:sequence></xs:complexType></xs:element>`,
    );
    const r = buildXsdDiagram(xsd, { maxBoxes: 10 });
    expect(r.ok && r.truncated).toBe(true);
  });

  it('merges declarations from additional schema documents', () => {
    const main = wrap('<xs:element name="doc" type="PartType"/>');
    const part = wrap(
      '<xs:complexType name="PartType"><xs:sequence><xs:element name="p" type="xs:string"/></xs:sequence></xs:complexType><xs:element name="extra" type="xs:int"/>',
    );
    const alone = buildXsdDiagram(main);
    expect(alone.ok && describeXsdDiagram(alone.root).join('|')).toContain('PartType (external)');
    const merged = buildXsdDiagram(main, { additionalSchemas: [part, '<broken', '<a/>'] });
    if (!merged.ok) throw new Error(merged.reason);
    expect(describeXsdDiagram(merged.root).join('\n')).toContain('p : xs:string');
    expect(merged.globalElements).toEqual(['doc', 'extra']);
  });
});

describe('buildXsdDiagram collapseRepeats', () => {
  const xsd = wrap(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element ref="p"/><xs:element ref="q"/><xs:element ref="p"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="p" type="Inline"/>
    <xs:element name="q" type="Inline"/>
    <xs:complexType name="Inline"><xs:sequence><xs:element name="b" type="xs:string"/></xs:sequence></xs:complexType>`);

  it('expands every use by default', () => {
    expect(lines(xsd).filter((l) => l.includes('b : xs:string'))).toHaveLength(3);
  });

  it('shows a referenced element and a named type only once, then marks repeats', () => {
    const r = buildXsdDiagram(xsd, { collapseRepeats: true });
    if (!r.ok) throw new Error(r.reason);
    const out = describeXsdDiagram(r.root);
    expect(out.filter((l) => l.includes('b : xs:string'))).toHaveLength(1);
    expect(out.some((l) => /^ {4}p : Inline \(repeat\)$/.test(l))).toBe(true);
    expect(out.some((l) => /^ {4}q : Inline \(repeat\)$/.test(l))).toBe(true);
  });
});

describe('buildXsdDiagram collapseAttributes', () => {
  const xsd = wrap(`<xs:element name="doc" type="Doc"/>
    <xs:complexType name="Base"><xs:attribute name="id" type="xs:ID" use="required"/></xs:complexType>
    <xs:complexType name="Doc"><xs:complexContent><xs:extension base="Base">
      <xs:sequence><xs:element name="b" type="xs:string"/></xs:sequence>
      <xs:attributeGroup ref="Common"/><xs:anyAttribute/>
    </xs:extension></xs:complexContent></xs:complexType>
    <xs:attributeGroup name="Common"><xs:attribute name="lang"/><xs:attribute name="class"/></xs:attributeGroup>`);

  it('folds all attributes of an element, including bases and groups, into one box', () => {
    const r = buildXsdDiagram(xsd, { collapseAttributes: true });
    if (!r.ok) throw new Error(r.reason);
    const attrs = r.root.children.filter((c) => c.kind === 'attribute');
    expect(attrs).toHaveLength(1);
    expect(attrs[0]?.label).toBe('×4');
    expect(attrs[0]?.fullDocumentation).toBe('@id! @lang @class @*');
    expect(attrs[0]?.typeLabel).toBe('@id! @lang @class …');
    expect(r.root.children.some((c) => c.kind === 'sequence')).toBe(true);
  });

  it('keeps one box per attribute by default', () => {
    const r = buildXsdDiagram(xsd);
    if (!r.ok) throw new Error(r.reason);
    expect(r.root.children.filter((c) => c.kind === 'attribute')).toHaveLength(3);
  });
});
