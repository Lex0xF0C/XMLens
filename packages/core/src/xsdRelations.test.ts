import { describe, expect, it } from 'vitest';
import { buildXsdIndex } from './xsdIndex';
import {
  ancestorPaths,
  buildDeclGraph,
  buildNameGraph,
  hubRows,
  impactOf,
  neighborhood,
  relationMatrix,
  DEFAULT_REL_KINDS,
  REL_EDGE_KINDS,
} from './xsdRelations';

const XSD = `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" elementFormDefault="qualified">
  <xs:element name="doc" type="DocType"/>
  <xs:complexType name="DocType">
    <xs:sequence><xs:group ref="blocks" maxOccurs="unbounded"/></xs:sequence>
  </xs:complexType>
  <xs:group name="blocks">
    <xs:choice><xs:element ref="p"/><xs:element ref="note"/></xs:choice>
  </xs:group>
  <xs:element name="p" type="InlineType"/>
  <xs:element name="note" type="NoteType"/>
  <xs:complexType name="InlineType" mixed="true">
    <xs:sequence><xs:element ref="b" minOccurs="0" maxOccurs="unbounded"/></xs:sequence>
  </xs:complexType>
  <xs:complexType name="NoteType">
    <xs:complexContent><xs:extension base="InlineType"><xs:attribute name="n" type="xs:string"/></xs:extension></xs:complexContent>
  </xs:complexType>
  <xs:element name="b" type="xs:string"/>
  <xs:element name="strong" substitutionGroup="b" type="xs:string"/>
</xs:schema>`;

function setup() {
  const r = buildXsdIndex(XSD);
  if (!r.ok) throw new Error('index');
  return { decl: buildDeclGraph(r.index), name: buildNameGraph(r.index) };
}
const DEFAULT = new Set(DEFAULT_REL_KINDS);
const ALL = new Set(REL_EDGE_KINDS);

describe('declaration graph', () => {
  it('orients containment from user to used and inheritance from base to derived', () => {
    const { decl } = setup();
    const has = (parent: string, child: string, kind: string) =>
      decl.edges.some((e) => e.parent === parent && e.child === child && e.kind === kind);
    expect(has('element:doc', 'complexType:DocType', 'child')).toBe(true);
    expect(has('complexType:DocType', 'group:blocks', 'group')).toBe(true);
    expect(has('group:blocks', 'element:p', 'child')).toBe(true);
    expect(has('complexType:InlineType', 'complexType:NoteType', 'inherit')).toBe(true);
    expect(has('element:b', 'element:strong', 'substitution')).toBe(true);
  });

  it('finds parents and children in a neighborhood', () => {
    const { decl } = setup();
    const n = neighborhood(decl, 'group:blocks', { kinds: DEFAULT });
    expect(n.levels.get('group:blocks')).toBe(0);
    expect(n.levels.get('complexType:DocType')).toBe(-1);
    expect(n.levels.get('element:p')).toBe(1);
    expect(n.levels.has('element:strong')).toBe(false);
    const deeper = neighborhood(decl, 'group:blocks', { kinds: DEFAULT, depth: 2 });
    expect(deeper.levels.get('element:doc')).toBe(-2);
    expect(deeper.levels.get('complexType:InlineType')).toBe(2);
  });

  it('hides edge kinds that are switched off', () => {
    const { decl } = setup();
    const noGroups = neighborhood(decl, 'group:blocks', {
      kinds: new Set(['child' as const]),
    });
    expect(noGroups.levels.has('complexType:DocType')).toBe(false);
    const withSubst = neighborhood(decl, 'element:b', { kinds: ALL });
    expect(withSubst.levels.get('element:strong')).toBe(1);
  });

  it('counts neighbours beyond the per-node limit instead of dropping them silently', () => {
    const { decl } = setup();
    const n = neighborhood(decl, 'group:blocks', { kinds: DEFAULT, maxPerNode: 1 });
    expect(n.hidden.get('group:blocks')?.children).toBe(1);
  });

  it('lists paths from the top to an element, naming the groups and types in between', () => {
    const { decl } = setup();
    const r = ancestorPaths(decl, 'element:p', { kinds: DEFAULT });
    expect(r.paths).toHaveLength(1);
    expect(r.paths[0]?.nodes).toEqual([
      'element:doc',
      'complexType:DocType',
      'group:blocks',
      'element:p',
    ]);
    expect(r.paths[0]?.kinds).toEqual(['child', 'group', 'child']);
  });

  it('reports every dependent declaration with its distance', () => {
    const { decl } = setup();
    const i = impactOf(decl, 'group:blocks', { kinds: DEFAULT });
    expect(i.distances.get('complexType:DocType')).toBe(1);
    expect(i.distances.get('element:doc')).toBe(2);
    expect(i.truncated).toBe(false);
    const base = impactOf(decl, 'complexType:InlineType', { kinds: DEFAULT });
    expect(base.distances.has('complexType:NoteType')).toBe(true);
    expect(base.distances.has('element:note')).toBe(true);
    expect(base.distances.has('element:doc')).toBe(true);
  });

  it('ranks hubs by dependent declarations and builds a matrix', () => {
    const { decl } = setup();
    const rows = hubRows(decl, { kinds: DEFAULT });
    expect(rows[0]?.impact).toBeGreaterThanOrEqual(rows[1]?.impact ?? 0);
    const g = rows.find((r) => r.id === 'group:blocks');
    expect(g?.directUsers).toBe(1);
    expect(g?.impact).toBe(2);
    const m = relationMatrix(decl, ['complexType:DocType'], ['group:blocks', 'element:p'], DEFAULT);
    expect(m[0]?.[0]).toEqual(['group']);
    expect(m[0]?.[1]).toEqual([]);
  });

  it('stops cyclic paths and caps impact', () => {
    const r = buildXsdIndex(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="a" type="A"/><xs:complexType name="A"><xs:sequence><xs:element ref="a" minOccurs="0"/></xs:sequence></xs:complexType>
    </xs:schema>`);
    if (!r.ok) throw new Error('index');
    const g = buildDeclGraph(r.index);
    const p = ancestorPaths(g, 'element:a', { kinds: DEFAULT });
    expect(p.paths.length).toBeLessThanOrEqual(2);
    const i = impactOf(g, 'element:a', { kinds: DEFAULT, maxNodes: 1 });
    expect(i.truncated).toBe(true);
  });
});

describe('element-name graph', () => {
  it('follows effective parents and children by name', () => {
    const { name } = setup();
    const r = ancestorPaths(name, 'b', { kinds: DEFAULT });
    expect(r.paths.map((p) => p.nodes.join('/'))).toContain('doc/p/b');
    expect(r.paths.map((p) => p.nodes.join('/'))).toContain('doc/note/b');
    const n = neighborhood(name, 'p', { kinds: DEFAULT });
    expect(n.levels.get('doc')).toBe(-1);
    expect(n.levels.get('b')).toBe(1);
  });
});
