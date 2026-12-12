import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import {
  buildContentAutomaton,
  checkSequence,
  serializeComposed,
  type ContentAutomaton,
} from './xsdContentModel';

const idx = (body: string): XsdIndex => {
  const r = buildXsdIndex(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`,
  );
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

const SCHEMA = `
  <xs:element name="doc" type="DocType"/>
  <xs:complexType name="Base"><xs:sequence><xs:element name="head" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:complexType name="DocType"><xs:complexContent><xs:extension base="Base"><xs:sequence>
    <xs:element name="meta" type="xs:string" minOccurs="0"/>
    <xs:choice maxOccurs="unbounded"><xs:element ref="p"/><xs:group ref="lists"/></xs:choice>
    <xs:element name="end" type="xs:string" minOccurs="0" maxOccurs="2"/>
  </xs:sequence></xs:extension></xs:complexContent></xs:complexType>
  <xs:group name="lists"><xs:choice><xs:element name="ul" type="xs:string"/><xs:element name="ol" type="xs:string"/></xs:choice></xs:group>
  <xs:element name="p" type="xs:string"/>
  <xs:element name="block" abstract="true" type="xs:string"/>
  <xs:element name="para" substitutionGroup="block" type="xs:string"/>
  <xs:element name="table" substitutionGroup="block" type="xs:string"/>
  <xs:element name="body"><xs:complexType><xs:sequence>
    <xs:element ref="block" maxOccurs="unbounded"/><xs:any namespace="##other" processContents="lax" minOccurs="0"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="card"><xs:complexType><xs:all>
    <xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string" minOccurs="0"/><xs:element name="c" type="xs:string"/>
  </xs:all></xs:complexType></xs:element>
  <xs:element name="big"><xs:complexType><xs:sequence><xs:element name="x" type="xs:string" maxOccurs="500"/></xs:sequence></xs:complexType></xs:element>
  <xs:element name="free"/>
  <xs:element name="text" type="xs:string"/>`;

const index = idx(SCHEMA);
const auto = (key: string): ContentAutomaton =>
  buildContentAutomaton(index, { kind: 'decl', key: `element:${key}` });
const names = (a: ContentAutomaton, seq: string[]): string[] => {
  let s = a.start;
  for (const n of seq) {
    const next = a.step(s, n);
    if (next === undefined) throw new Error(`not allowed: ${n}`);
    s = next;
  }
  return a.allowed(s).map((x) => x.name);
};

describe('buildContentAutomaton', () => {
  it('puts the base model first for extensions and resolves groups', () => {
    const a = auto('doc');
    expect(a.modelText).toBe('((head), (meta?, (p | ‹lists›)+, end{0,2}))');
    expect(names(a, [])).toEqual(['head']);
    expect(names(a, ['head'])).toEqual(['meta', 'ol', 'p', 'ul']);
    expect(names(a, ['head', 'p', 'ul'])).toEqual(['end', 'ol', 'p', 'ul']);
  });

  it('knows when the content may end', () => {
    const a = auto('doc');
    const s = a.step(a.step(a.start, 'head') ?? [], 'p') ?? [];
    expect(a.canEnd(a.start)).toBe(false);
    expect(a.canEnd(s)).toBe(true);
  });

  it('expands substitution groups (abstract heads excluded) and wildcards', () => {
    const a = auto('body');
    expect(names(a, [])).toEqual(['para', 'table']);
    const allowed = a.allowed(a.step(a.start, 'para') ?? []);
    expect(allowed.map((x) => x.name)).toEqual(['para', 'table', '*']);
    expect(allowed.at(-1)?.wildcard).toEqual({ namespace: '##other', processContents: 'lax' });
    expect(allowed[0]?.target).toEqual({ kind: 'decl', key: 'element:para' });
  });

  it('handles xs:all in any order with required members', () => {
    const a = auto('card');
    expect(names(a, ['c'])).toEqual(['a', 'b']);
    expect(checkSequence(a, ['c', 'a']).ok).toBe(true);
    expect(checkSequence(a, ['b', 'a']).reason).toBe('incomplete');
    expect(checkSequence(a, ['a', 'a']).reason).toBe('maxReached');
  });

  it('marks large occurrence bounds as approximated', () => {
    expect(auto('big').approximations).toContain('largeOccurs');
    expect(auto('doc').approximations).toEqual([]);
  });

  it('distinguishes untyped, simple, and element content', () => {
    expect(auto('free').anyContent).toBe(true);
    expect(auto('text').hasModel).toBe(false);
    expect(auto('text').anyContent).toBe(false);
    expect(checkSequence(auto('free'), ['anything']).ok).toBe(true);
  });

  it('descends into local elements', () => {
    const a = auto('doc');
    const meta = a.allowed(a.step(a.start, 'head') ?? []).find((x) => x.name === 'meta');
    expect(meta?.target).toMatchObject({ kind: 'local', name: 'meta', typeLabel: 'xs:string' });
  });
});

describe('checkSequence', () => {
  const a = auto('doc');
  it('accepts a valid sequence', () => {
    expect(checkSequence(a, ['head', 'meta', 'p', 'ol', 'end', 'end'])).toMatchObject({ ok: true });
  });
  it('explains the first failure', () => {
    expect(checkSequence(a, ['head', 'zzz'])).toMatchObject({
      ok: false,
      failAt: 1,
      reason: 'notInModel',
    });
    expect(checkSequence(a, ['p'])).toMatchObject({ ok: false, failAt: 0, reason: 'order' });
    expect(checkSequence(a, ['head', 'p', 'end', 'end', 'end'])).toMatchObject({
      failAt: 4,
      reason: 'maxReached',
    });
    const short = checkSequence(a, ['head']);
    expect(short).toMatchObject({ ok: false, failAt: 1, reason: 'incomplete' });
    expect(short.expected.map((x) => x.name)).toContain('p');
  });
});

describe('serializeComposed', () => {
  it('writes the composed tree with namespace, placeholders, and required attributes', () => {
    const i = idx(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element name="n" type="xs:int"/><xs:element ref="note"/>
    </xs:sequence><xs:attribute name="id" type="xs:ID" use="required"/></xs:complexType></xs:element>
    <xs:element name="note" type="xs:string"/>`);
    const a = buildContentAutomaton(i, { kind: 'decl', key: 'element:doc' });
    const [n] = a.allowed(a.start);
    const s1 = a.step(a.start, 'n') ?? [];
    const [note] = a.allowed(s1);
    const xml = serializeComposed(i, {
      name: 'doc',
      target: { kind: 'decl', key: 'element:doc' },
      children: [
        { name: 'n', ...(n?.target ? { target: n.target } : {}), children: [] },
        { name: 'note', ...(note?.target ? { target: note.target } : {}), children: [] },
        { name: '*', children: [] },
      ],
    });
    expect(xml).toBe(
      '<tns:doc xmlns:tns="urn:t" id="id1">\n  <n>0</n>\n  <tns:note>text</tns:note>\n  <!-- any element -->\n</tns:doc>\n',
    );
  });
});
