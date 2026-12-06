import { describe, expect, it } from 'vitest';
import { buildXsdIndex, type XsdIndex } from './xsdIndex';
import { buildProfileTable } from './xsdProfile';

const idx = (body: string): XsdIndex => {
  const r = buildXsdIndex(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`,
  );
  if (!r.ok) throw new Error(r.reason);
  return r.index;
};

const type = (name: string, children: string, attrs = ''): string =>
  `<xs:complexType name="${name}"><xs:sequence>${children}</xs:sequence>${attrs}</xs:complexType>`;
const el = (n: string, occurs = ''): string =>
  `<xs:element name="${n}" type="xs:string" ${occurs}/>`;
const root = '<xs:element name="doc" type="Doc"/>';

const BASE = idx(
  root +
    type(
      'Doc',
      el('a') + el('b', 'minOccurs="0"') + el('c', 'minOccurs="0"'),
      '<xs:attribute name="id" type="xs:string"/><xs:attribute name="lang" type="xs:string"/>',
    ),
);

const row = (columns: { label: string; index: XsdIndex }[], name: string, kind = 'complexType') => {
  const t = buildProfileTable(columns);
  return t.rows.find((r) => r.kind === kind && r.name === name);
};

describe('buildProfileTable', () => {
  it('marks a profile that only removes things as narrower', () => {
    const profile = idx(
      root +
        type(
          'Doc',
          el('a') + el('b', 'minOccurs="0"'),
          '<xs:attribute name="id" type="xs:string"/>',
        ),
    );
    const d = row(
      [
        { label: 'base', index: BASE },
        { label: 'p', index: profile },
      ],
      'Doc',
    )?.diffs[0];
    expect(d?.status).toBe('narrower');
    expect(d?.removedChildren).toEqual(['c']);
    expect(d?.removedAttributes).toEqual(['lang']);
    expect(d?.extraChildren).toEqual([]);
  });

  it('flags children, attributes, and wider occurrence that only the profile allows', () => {
    const profile = idx(
      root +
        type(
          'Doc',
          el('a', 'minOccurs="0" maxOccurs="unbounded"') +
            el('b', 'minOccurs="0"') +
            el('c', 'minOccurs="0"') +
            el('x'),
          '<xs:attribute name="id" type="xs:string"/><xs:attribute name="lang" type="xs:string"/><xs:attribute name="extra" type="xs:string"/>',
        ),
    );
    const d = row(
      [
        { label: 'base', index: BASE },
        { label: 'p', index: profile },
      ],
      'Doc',
    )?.diffs[0];
    expect(d?.status).toBe('beyond');
    expect(d?.extraChildren).toEqual(['x']);
    expect(d?.extraAttributes).toEqual(['extra']);
    expect(d?.looser).toEqual(['a: 1 → 0..*']);
  });

  it('reports narrower occurrence, order differences, and wildcards', () => {
    const tight = idx(
      root +
        type(
          'Doc',
          el('a') + el('b') + el('c', 'minOccurs="0"'),
          '<xs:attribute name="id" type="xs:string"/><xs:attribute name="lang" type="xs:string"/>',
        ),
    );
    const t = row(
      [
        { label: 'base', index: BASE },
        { label: 'p', index: tight },
      ],
      'Doc',
    )?.diffs[0];
    expect(t?.tighter).toEqual(['b: 0..1 → 1']);
    expect(t?.status).toBe('narrower');
    const swapped = idx(
      root +
        type(
          'Doc',
          el('b', 'minOccurs="0"') + el('a') + el('c', 'minOccurs="0"'),
          '<xs:attribute name="id" type="xs:string"/><xs:attribute name="lang" type="xs:string"/>',
        ),
    );
    expect(
      row(
        [
          { label: 'base', index: BASE },
          { label: 'p', index: swapped },
        ],
        'Doc',
      )?.diffs[0]?.orderDiffers,
    ).toBe(true);
    const open = idx(
      root +
        `<xs:complexType name="Doc"><xs:sequence>${el('a')}${el('b', 'minOccurs="0"')}${el('c', 'minOccurs="0"')}<xs:any namespace="##other"/></xs:sequence><xs:attribute name="id" type="xs:string"/><xs:attribute name="lang" type="xs:string"/></xs:complexType>`,
    );
    const w = row(
      [
        { label: 'base', index: BASE },
        { label: 'p', index: open },
      ],
      'Doc',
    )?.diffs[0];
    expect(w?.wildcardAdded).toBe(true);
    expect(w?.status).toBe('beyond');
  });

  it('reports an identical profile as same and a missing type as absent', () => {
    const same = row(
      [
        { label: 'base', index: BASE },
        { label: 'p', index: BASE },
      ],
      'Doc',
    )?.diffs[0];
    expect(same?.status).toBe('same');
    const other = idx('<xs:element name="z" type="xs:string"/>');
    const d = row(
      [
        { label: 'base', index: BASE },
        { label: 'p', index: other },
      ],
      'Doc',
    )?.diffs[0];
    expect(d?.status).toBe('absent');
  });

  it('lists elements whose type was replaced and records how a type is derived', () => {
    const swapped = idx(
      '<xs:element name="doc" type="DocP"/>' +
        '<xs:complexType name="DocP"><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence></xs:complexType>',
    );
    const t = buildProfileTable([
      { label: 'base', index: BASE },
      { label: 'p', index: swapped },
    ]);
    expect(t.typeSwaps.find((s) => s.name === 'doc')?.labels).toEqual([['Doc'], ['DocP']]);
    const restricted = idx(
      root +
        '<xs:complexType name="Base0"><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence></xs:complexType>' +
        '<xs:complexType name="Doc"><xs:complexContent><xs:restriction base="Base0"><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence></xs:restriction></xs:complexContent></xs:complexType>',
    );
    expect(
      row(
        [
          { label: 'b', index: BASE },
          { label: 'r', index: restricted },
        ],
        'Doc',
      )?.cells[1]?.derivation,
    ).toBe('restriction');
    expect(
      row(
        [
          { label: 'b', index: BASE },
          { label: 'r', index: BASE },
        ],
        'Doc',
      )?.cells[1]?.derivation,
    ).toBe('none');
  });

  it('supports three columns and caps the rows', () => {
    const three = buildProfileTable([
      { label: 'a', index: BASE },
      { label: 'b', index: BASE },
      { label: 'c', index: BASE },
    ]);
    expect(three.rows[0]?.diffs).toHaveLength(2);
    expect(
      buildProfileTable(
        [
          { label: 'a', index: BASE },
          { label: 'b', index: BASE },
        ],
        { maxRows: 2 },
      ).truncated,
    ).toBe(true);
  });

  it('handles element-name rows by union of children', () => {
    const r = row(
      [
        { label: 'a', index: BASE },
        { label: 'b', index: BASE },
      ],
      'doc',
      'elementName',
    );
    expect(r?.cells[0]?.children.map((c) => c.name)).toEqual(['a', 'b', 'c']);
  });
});
