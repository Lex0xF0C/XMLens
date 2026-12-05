import { describe, expect, it } from 'vitest';
import { buildXsdIndex } from './xsdIndex';
import {
  renderReferenceHtml,
  renderReferenceMarkdown,
  type ReferenceLabels,
} from './xsdReferenceExport';

const L: ReferenceLabels = {
  title: 'Reference',
  lang: 'en',
  kinds: {
    element: 'element',
    complexType: 'complex type',
    simpleType: 'simple type',
    group: 'group',
    attributeGroup: 'attribute group',
    attribute: 'attribute',
  },
  roles: {
    type: 'typed as',
    ref: 'referenced by',
    base: 'derives from this in',
    group: 'uses group in',
    attributeGroup: 'uses attribute group in',
    substitutionGroup: 'substitutes in',
    attributeType: 'attribute typed in',
    memberType: 'union member in',
    itemType: 'list item in',
  },
  noDescription: '(no description)',
  source: 'Defined at',
  line: (n) => `line ${n}`,
  otherFile: 'other file',
  type: 'Type',
  derivation: { extension: 'extension of', restriction: 'restriction of' },
  substitution: 'Substitution group',
  abstract: 'Abstract',
  nillable: 'Nillable',
  mixed: 'Mixed',
  yes: 'yes',
  defaultValue: 'Default',
  fixedValue: 'Fixed',
  model: 'Content model',
  children: 'Children',
  attributes: 'Attributes',
  facets: 'Restrictions',
  usedBy: 'Used by',
  derived: 'Derived types',
  members: 'Substitutable',
  col: {
    name: 'Name',
    type: 'Type',
    occurrence: 'Occurrence',
    use: 'Use',
    constraints: 'Constraints',
    origin: 'Origin',
    description: 'Description',
  },
  required: 'required',
  optional: 'optional',
  origin: { own: 'own', base: 'inherited', group: 'group' },
  toc: 'Contents',
};

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t">
  <xs:simpleType name="Status"><xs:restriction base="xs:string"><xs:enumeration value="a|b"/></xs:restriction></xs:simpleType>
  <xs:complexType name="Base">
    <xs:annotation><xs:documentation>Line one &lt;b&gt; &amp; "q".
Line two.</xs:documentation></xs:annotation>
    <xs:sequence><xs:element name="head" type="xs:string"/></xs:sequence>
    <xs:attribute name="status" type="Status" use="required"/>
  </xs:complexType>
  <xs:element name="doc" type="Base"/>
</xs:schema>`;

const index = (() => {
  const r = buildXsdIndex(XSD);
  if (!r.ok) throw new Error(r.reason);
  return r.index;
})();

describe('renderReferenceMarkdown', () => {
  const md = renderReferenceMarkdown(index, L);
  it('has a section per declaration with description, model, tables, and back references', () => {
    expect(md).toContain('# Reference');
    expect(md).toContain('## complex type `Base`');
    expect(md).toContain('> Line one <b> & "q". Line two.');
    expect(md).toContain('**Content model:** `head`');
    expect(md).toContain('| Name | Occurrence | Type |');
    expect(md).toContain('| @status | Status | required | enumeration: a\\|b | own |  |');
    expect(md).toContain('- typed as: element doc');
    expect(md).toContain('_(no description)_');
  });
});

describe('renderReferenceHtml', () => {
  const html = renderReferenceHtml(index, L);
  it('is self-contained, linked, escaped, and script-free', () => {
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('Line one &lt;b&gt; &amp; &quot;q&quot;. Line two.');
    expect(html).toMatch(/<a href="#d\d+">Base<\/a>/);
    expect(html).toContain('<h2 id="d');
  });
});
