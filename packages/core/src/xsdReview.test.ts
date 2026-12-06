import { describe, expect, it } from 'vitest';
import { buildXsdIndex } from './xsdIndex';
import {
  namespaceVersion,
  prepareXsdReview,
  reviewDescriptions,
  reviewAnnotations,
  reviewWeaknesses,
  sameVersion,
  type XsdReviewInput,
} from './xsdReview';

const doc = (text: string): string =>
  `<xs:annotation><xs:documentation>${text}</xs:documentation></xs:annotation>`;

const inputOf = (xsd: string): XsdReviewInput => {
  const r = prepareXsdReview(xsd);
  if (!r.ok) throw new Error(r.reason);
  return r.input;
};

const wrap = (body: string, ns = 'http://example.org/ns/demo/3.0'): string =>
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${ns}">\n${body}\n</xs:schema>`;

describe('prepareXsdReview', () => {
  it('rejects bad input', () => {
    expect(prepareXsdReview('')).toEqual({ ok: false, reason: 'empty' });
    expect(prepareXsdReview('<a>')).toEqual({ ok: false, reason: 'not-well-formed' });
    expect(prepareXsdReview('<a/>')).toEqual({ ok: false, reason: 'not-schema' });
  });
});

describe('reviewDescriptions', () => {
  const xsd = wrap(`
  <xs:element name="hcontainer" type="xs:string">${doc('The element hcontainr is a container.')}</xs:element>
  <xs:element name="paragraph" type="xs:string">${doc('The element Paragraph holds text.')}</xs:element>
  <xs:element name="items" type="xs:string">${doc('The element item groups things.')}</xs:element>
  <xs:element name="subject" type="xs:string">${doc('The element subjectt is here.')}</xs:element>
  <xs:element name="clause" type="xs:string">${doc('The element clasue is here.')}</xs:element>
  <xs:element name="alpha" type="xs:string">${doc('The element beta is the first.')}</xs:element>
  <xs:element name="beta" type="xs:string">${doc('The element alpha is the second.')}</xs:element>
  <xs:element name="gamma" type="xs:string">${doc('The element gamma is fine.')}</xs:element>
  <xs:element name="delta" type="xs:string">${doc('The element contains the delta.')}</xs:element>
  <xs:element name="epsilon" type="xs:string">${doc('Free text without the pattern.')}</xs:element>
  <xs:element name="zeta" type="xs:string"/>
  <xs:complexType name="holder"><xs:sequence>
    <xs:element name="inner" type="xs:string">${doc('The element Outer_Name is nested.')}</xs:element>
  </xs:sequence><xs:attribute name="eId" type="xs:string">${doc('The attribute eid is the id.')}</xs:attribute></xs:complexType>`);
  const r = reviewDescriptions(inputOf(xsd));
  const by = (name: string) => r.findings.find((f) => f.name === name);

  it('classifies spelling, case, plural, drop, insert and transposition', () => {
    expect(by('hcontainer')).toMatchObject({
      mismatch: 'dropped',
      subject: 'hcontainr',
      confidence: 'high',
    });
    expect(by('paragraph')).toMatchObject({ mismatch: 'case', confidence: 'high' });
    expect(by('items')).toMatchObject({ mismatch: 'plural', subject: 'item' });
    expect(by('subject')).toMatchObject({ mismatch: 'inserted' });
    expect(by('clause')).toMatchObject({ mismatch: 'transposed' });
    expect(by('eId')).toMatchObject({ mismatch: 'case', declKind: 'attribute' });
  });

  it('reports a swapped pair once and keeps line numbers', () => {
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]?.a.name).toBe('alpha');
    expect(r.swaps[0]?.b.name).toBe('beta');
    expect(by('alpha')).toBeUndefined();
    expect(r.swaps[0]?.a.line).toBe(8);
  });

  it('reports a name-like but unrelated subject at low confidence', () => {
    expect(by('inner')).toMatchObject({ mismatch: 'unrelated', confidence: 'low' });
  });

  it('ignores matching, missing, non-standard, and sentence-like descriptions', () => {
    for (const n of ['gamma', 'delta', 'epsilon', 'zeta']) expect(by(n)).toBeUndefined();
    expect(r.checked).toBeGreaterThan(8);
  });

  it('flags a description that names another declaration', () => {
    const o = reviewDescriptions(
      inputOf(
        wrap(`<xs:element name="one" type="xs:string">${doc('The element two is x.')}</xs:element>
              <xs:element name="two" type="xs:string"/>`),
      ),
    );
    expect(o.findings[0]).toMatchObject({ mismatch: 'otherDeclaration', otherDeclaration: 'two' });
  });

  it('handles same-name declarations independently and respects the cap', () => {
    const many = Array.from(
      { length: 5 },
      (_, i) =>
        `<xs:element name="e${i}x" type="xs:string">${doc(`The element e${i}y is x.`)}</xs:element>`,
    ).join('');
    const o = reviewDescriptions(inputOf(wrap(many)), { maxFindings: 2 });
    expect(o.findings).toHaveLength(2);
    expect(o.truncated).toBe(true);
  });
});

describe('reviewWeaknesses', () => {
  const xsd = wrap(`
  <xs:simpleType name="docRef"><xs:restriction base="xs:anyURI"/></xs:simpleType>
  <xs:simpleType name="strictURI"><xs:restriction base="xs:anyURI"><xs:pattern value="#.+"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="plain"><xs:restriction base="xs:anyURI"/></xs:simpleType>
  <xs:complexType name="inlineType">
    <xs:choice maxOccurs="unbounded">
      <xs:element name="a" type="xs:string"/>
      <xs:element name="b" type="xs:string" maxOccurs="unbounded"/>
      <xs:element name="c" type="xs:string" maxOccurs="1"/>
    </xs:choice>
    <xs:attribute name="href" type="docRef"/>
    <xs:attribute name="version" type="xs:string" fixed="2.0"/>
    <xs:attribute name="other" type="xs:string" fixed="1"/>
    <xs:attribute name="ok" type="xs:string" fixed="3.0.0"/>
  </xs:complexType>
  <xs:complexType name="bounded"><xs:choice><xs:element name="q" type="xs:string"/></xs:choice></xs:complexType>`);
  const input = inputOf(xsd);

  it('lists unconstrained anyURI reference types only', () => {
    const r = reviewWeaknesses(input);
    expect(r.anyUriRef?.map((s) => s.name)).toEqual(['docRef']);
  });

  it('counts identity constraints and notes a missing keyref', () => {
    const r = reviewWeaknesses(input);
    expect(r.keyCounts).toEqual({ key: 0, keyref: 0, unique: 0 });
    expect(r.noKeyref?.referenceAttributes.map((s) => s.name)).toEqual(['href']);
    const withKeyref = reviewWeaknesses(
      inputOf(
        wrap(`<xs:element name="r"><xs:complexType/>
          <xs:key name="k"><xs:selector xpath="a"/><xs:field xpath="@id"/></xs:key>
          <xs:keyref name="kr" refer="k"><xs:selector xpath="a"/><xs:field xpath="@r"/></xs:keyref>
          <xs:unique name="u"><xs:selector xpath="a"/><xs:field xpath="@id"/></xs:unique></xs:element>
          <xs:attribute name="href" type="xs:anyURI"/>`),
      ),
    );
    expect(withKeyref.keyCounts).toEqual({ key: 1, keyref: 1, unique: 1 });
    expect(withKeyref.noKeyref).toBeUndefined();
  });

  it('compares fixed versions numerically with the namespace version', () => {
    const r = reviewWeaknesses(input);
    expect(r.fixedVersion?.namespaceVersion).toBe('3.0');
    expect(r.fixedVersion?.spots.map((s) => s.name)).toEqual(['version']);
    expect(sameVersion('3.0.0', '3.0')).toBe(true);
    expect(sameVersion('3.1', '3.0')).toBe(false);
    expect(namespaceVersion('http://x.org/ns/akn/3.0')).toBe('3.0');
    expect(namespaceVersion('http://x.org/ns/akn')).toBe('');
  });

  it('finds single-occurrence particles in an unbounded choice with the container', () => {
    const r = reviewWeaknesses(input);
    expect(r.unboundedChoice?.map((s) => [s.name, s.container])).toEqual([
      ['a', 'complexType inlineType'],
      ['c', 'complexType inlineType'],
    ]);
  });

  it('runs only the enabled checks', () => {
    const r = reviewWeaknesses(input, { enabled: ['anyUriRef'] });
    expect(r.anyUriRef).toHaveLength(1);
    expect(r.unboundedChoice).toBeUndefined();
    expect(r.fixedVersion).toBeUndefined();
    expect(r.noKeyref).toBeUndefined();
  });

  it('gives nothing for a clean schema', () => {
    const r = reviewWeaknesses(inputOf(wrap('<xs:element name="e" type="xs:string"/>')));
    expect(r.anyUriRef).toEqual([]);
    expect(r.unboundedChoice).toEqual([]);
    expect(r.fixedVersion?.spots).toEqual([]);
  });
});

describe('reviewAnnotations', () => {
  const run = (body: string) => {
    const xsd = wrap(`${body}<xs:element name="root" type="xs:string"/>`);
    const built = buildXsdIndex(xsd);
    if (!built.ok) throw new Error(built.reason);
    return reviewAnnotations(inputOf(xsd), built.index);
  };

  it('flags an @attribute that the declaration does not have', () => {
    const r = run(`
    <xs:element name="a"><xs:complexType>
      <xs:attribute name="eId" type="xs:string"/>${doc('Use @eld to identify it.')}
    </xs:complexType></xs:element>
    <xs:complexType name="t">${doc('Carries @title and @eId.')}<xs:attribute name="eId" type="xs:string"/></xs:complexType>`);
    const missing = r.findings.filter((f) => f.check === 'missingAttribute');
    expect(missing.map((f) => f.evidence[0])).toContain('@title');
    expect(missing.find((f) => f.evidence[0] === '@title')?.confidence).toBe('low');
    expect(r.checkedMentions).toBeGreaterThan(0);
  });

  it('reports a close name with high confidence and inherited attributes as present', () => {
    const r = run(`
    <xs:complexType name="base"><xs:attribute name="eId" type="xs:string"/></xs:complexType>
    <xs:complexType name="d">${doc('Has @eld and @eId.')}<xs:complexContent><xs:extension base="base"/></xs:complexContent></xs:complexType>`);
    const m = r.findings.filter((f) => f.check === 'missingAttribute');
    expect(m).toHaveLength(1);
    expect(m[0]?.evidence[0]).toBe('@eld');
    expect(m[0]?.confidence).toBe('high');
  });

  it('compares required/optional wording with use', () => {
    const r = run(`
    <xs:complexType name="t">${doc('The @code attribute is required. The @note attribute is optional.')}
      <xs:attribute name="code" type="xs:string"/>
      <xs:attribute name="note" type="xs:string" use="required"/>
    </xs:complexType>`);
    const rq = r.findings.filter((f) => f.check === 'requirementMismatch');
    expect(rq.map((f) => f.evidence)).toEqual([
      ['@code: "required"', 'use="optional"'],
      ['@note: "optional"', 'use="required"'],
    ]);
  });

  it('is quiet when wording agrees, with no description, or with an attribute wildcard', () => {
    const r = run(`
    <xs:complexType name="ok">${doc('The @code attribute is required.')}<xs:attribute name="code" type="xs:string" use="required"/></xs:complexType>
    <xs:complexType name="plain"><xs:attribute name="code" type="xs:string"/></xs:complexType>
    <xs:complexType name="open">${doc('Mentions @zzz here.')}<xs:anyAttribute/></xs:complexType>`);
    expect(r.findings).toEqual([]);
  });

  it('compares structured <name> annotations with @name', () => {
    const r = run(`
    <xs:element name="clause" type="xs:string"><xs:annotation><xs:documentation><name>clauze</name><p>text</p></xs:documentation></xs:annotation></xs:element>
    <xs:element name="same" type="xs:string"><xs:annotation><xs:documentation><name>same</name></xs:documentation></xs:annotation></xs:element>`);
    const s = r.findings.filter((f) => f.check === 'structuredName');
    expect(s).toHaveLength(1);
    expect(s[0]?.evidence).toEqual(['clause', '<name>clauze</name>']);
    expect(s[0]?.mismatch).toBe('substituted');
    expect(r.checkedStructured).toBe(2);
  });

  it('handles an empty schema', () => {
    const r = run('<xs:element name="e" type="xs:string"/>');
    expect(r.findings).toEqual([]);
  });
});
