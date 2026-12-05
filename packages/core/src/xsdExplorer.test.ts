import { describe, expect, it } from 'vitest';
import { buildXsdDiagram, type XsdDiagramNode } from './xsdDiagram';
import {
  buildExplorerRows,
  expandedToDepth,
  filterVisibleIds,
  findNodePath,
  findUsages,
  formatCardinality,
  formatXsdPath,
  summarizeFacets,
} from './xsdExplorer';

const XSD = `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:simpleType name="Status">
    <xs:annotation><xs:documentation>Lifecycle state.</xs:documentation></xs:annotation>
    <xs:restriction base="xs:string">
      <xs:enumeration value="open"/>
      <xs:enumeration value="closed"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="ShortStatus">
    <xs:restriction base="Status"><xs:maxLength value="4"/></xs:restriction>
  </xs:simpleType>
  <xs:complexType name="Party">
    <xs:sequence>
      <xs:element name="name" type="xs:string">
        <xs:annotation>
          <xs:documentation xml:lang="en">Display
            name.</xs:documentation>
          <xs:documentation xml:lang="ja">表示名</xs:documentation>
        </xs:annotation>
      </xs:element>
    </xs:sequence>
    <xs:attribute name="status" type="ShortStatus" default="open">
      <xs:annotation><xs:documentation>Party status.</xs:documentation></xs:annotation>
    </xs:attribute>
  </xs:complexType>
  <xs:element name="order">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="buyer" type="Party"/>
        <xs:element name="seller" type="Party" minOccurs="0" maxOccurs="unbounded" nillable="true"/>
        <xs:element name="state" type="Status" fixed="open"/>
      </xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

function diagram(): XsdDiagramNode {
  const r = buildXsdDiagram(XSD);
  if (!r.ok) throw new Error('diagram failed');
  return r.root;
}

function find(root: XsdDiagramNode, label: string, kind = 'element'): XsdDiagramNode {
  const walk = (n: XsdDiagramNode): XsdDiagramNode | undefined =>
    n.label === label && n.kind === kind ? n : n.children.map(walk).find((x) => x !== undefined);
  const found = walk(root);
  if (found === undefined) throw new Error(`no ${label}`);
  return found;
}

describe('buildXsdDiagram explorer details', () => {
  it('records source line, full documentation with languages, and type documentation', () => {
    const root = diagram();
    const name = find(root, 'name');
    expect(name.fullDocumentation).toBe('[en] Display name.\n\n[ja] 表示名');
    expect(name.line).toBe(XSD.slice(0, XSD.indexOf('<xs:element name="name"')).split('\n').length);
    const state = find(root, 'state');
    expect(state.typeDocumentation).toBe('Lifecycle state.');
    expect(state.fixedValue).toBe('open');
  });

  it('resolves facets through the restriction chain (own first, then inherited)', () => {
    const root = diagram();
    const status = find(root, 'status', 'attribute');
    expect(status.baseType).toBe('xs:string');
    expect(status.defaultValue).toBe('open');
    expect(status.documentation).toBe('Party status.');
    expect(summarizeFacets(status.facets ?? [])).toBe('maxLength: 4; enumeration: open | closed');
  });

  it('marks nillable elements and keeps cardinality', () => {
    const seller = find(diagram(), 'seller');
    expect(seller.nillable).toBe(true);
    expect(formatCardinality(seller)).toBe('0..*');
    expect(formatCardinality(find(diagram(), 'buyer'))).toBe('1');
  });

  it('gives no source position to declarations from additional schemas', () => {
    const main = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="a" type="T"/></xs:schema>`;
    const other = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:complexType name="T"><xs:sequence><xs:element name="b" type="xs:string"/></xs:sequence></xs:complexType></xs:schema>`;
    const r = buildXsdDiagram(main, { additionalSchemas: [other] });
    if (!r.ok) throw new Error('failed');
    const b = find(r.root, 'b');
    expect(b.line).toBeUndefined();
    expect(r.root.line).toBe(2);
  });
});

describe('explorer model', () => {
  it('formats paths without compositors and with attributes', () => {
    const root = diagram();
    const status = find(root, 'status', 'attribute');
    const chain = findNodePath(root, status.id) ?? [];
    expect(chain.length).toBeGreaterThan(2);
    expect(formatXsdPath(chain)).toBe('/order/buyer/@status');
  });

  it('shows rows by expansion state, depth, and expand-all', () => {
    const root = diagram();
    const collapsed = buildExplorerRows(root, { expanded: new Set() });
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]?.expandable).toBe(true);
    const one = buildExplorerRows(root, { expanded: expandedToDepth(root, 2) });
    expect(one.map((r) => r.node.label)).toEqual(['order', 'sequence', 'buyer', 'seller', 'state']);
    const all = buildExplorerRows(root, { expanded: new Set(), expandAll: true });
    expect(all.some((r) => r.node.label === 'name')).toBe(true);
  });

  it('filters by text across name, type, facets, and documentation, keeping ancestors', () => {
    const root = diagram();
    const byFacet = filterVisibleIds(root, { text: 'lifecycle', missingDocumentation: false });
    expect(byFacet?.matches).toBeGreaterThan(0);
    const rows = buildExplorerRows(root, {
      expanded: new Set(),
      expandAll: true,
      visible: byFacet?.visible ?? null,
    });
    expect(rows[0]?.node.label).toBe('order');
    expect(rows.map((r) => r.node.label)).toContain('state');
    expect(rows.map((r) => r.node.label)).not.toContain('seller');
    expect(filterVisibleIds(root, { text: '  ', missingDocumentation: false })).toBeNull();
  });

  it('finds declarations without documentation', () => {
    const root = diagram();
    const f = filterVisibleIds(root, { text: '', missingDocumentation: true });
    const labels = buildExplorerRows(root, {
      expanded: new Set(),
      expandAll: true,
      visible: f?.visible ?? null,
    })
      .filter((r) => r.node.kind === 'element' || r.node.kind === 'attribute')
      .map((r) => r.node.label);
    expect(labels).toContain('buyer');
    expect(labels).not.toContain('name');
    expect(labels).not.toContain('status');
  });

  it('focuses a node: ancestors plus the subtree only', () => {
    const root = diagram();
    const seller = find(root, 'seller');
    const rows = buildExplorerRows(root, {
      expanded: new Set(),
      expandAll: true,
      focusId: seller.id,
    });
    expect(rows.map((r) => r.node.label)).toEqual([
      'order',
      'sequence',
      'seller',
      'sequence',
      'name',
      'status',
    ]);
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 2, 3, 4, 3]);
  });

  it('lists other uses of the same type and the same element name', () => {
    const root = diagram();
    const buyer = find(root, 'buyer');
    const usages = findUsages(root, buyer);
    expect(usages.map((u) => `${u.reason}:${u.path}`)).toEqual(['type:/order/seller']);
    const name = find(root, 'name');
    expect(findUsages(root, name).map((u) => u.path)).toEqual(['/order/seller/name']);
  });
});
