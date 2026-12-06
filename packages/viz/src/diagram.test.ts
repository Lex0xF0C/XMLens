import { describe, expect, it } from 'vitest';
import {
  buildDiagramSvgDocument,
  layoutLayeredGraph,
  layoutTreeDiagram,
  type DiagramTreeInput,
} from './index';

const t = (id: string, children: DiagramTreeInput[] = []): DiagramTreeInput => ({
  id,
  label: id,
  kind: 'element',
  children,
});

function find<T extends { readonly id: string }>(items: readonly T[], id: string): T {
  const found = items.find((b) => b.id === id);
  if (found === undefined) throw new Error(`missing ${id}`);
  return found;
}

describe('layoutTreeDiagram', () => {
  it('places columns by depth, stacks leaves, and centres parents', () => {
    const layout = layoutTreeDiagram(t('r', [t('a', [t('a1'), t('a2')]), t('b')]));
    const box = (id: string) => find(layout.boxes, id);
    expect(box('a1').y).toBeLessThan(box('a2').y);
    expect(box('a2').y).toBeLessThan(box('b').y);
    expect(box('a').y).toBeCloseTo((box('a1').y + box('a2').y) / 2);
    expect(box('r').x).toBeLessThan(box('a').x);
    expect(box('a').x).toBeLessThan(box('a1').x);
    expect(layout.links).toHaveLength(4);
    expect(layout.width).toBeGreaterThan(box('a1').x + box('a1').width);
  });

  it('handles very deep trees without recursion', () => {
    let node = t('leaf');
    for (let i = 0; i < 20_000; i += 1) node = t(`n${i}`, [node]);
    expect(layoutTreeDiagram(node).boxes).toHaveLength(20_001);
  });
});

describe('layoutLayeredGraph', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id, kind: 'file' }));
  it('layers by longest path and tolerates cycles', () => {
    const layout = layoutLayeredGraph(nodes, [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'a', to: 'c' },
      { from: 'c', to: 'a' },
      { from: 'a', to: 'zzz' },
    ]);
    const x = (id: string) => find(layout.boxes, id).x;
    expect(x('a')).toBeLessThan(x('b'));
    expect(x('b')).toBeLessThan(x('c'));
    expect(x('d')).toBe(x('a'));
    expect(layout.links).toHaveLength(4);
  });
});

describe('buildDiagramSvgDocument', () => {
  it('escapes text and is deterministic', () => {
    const layout = layoutTreeDiagram({ ...t('r'), label: '<a & "b">', sublabel: 'x' });
    const svg = buildDiagramSvgDocument(layout, { title: 'T<' });
    expect(svg).toContain('&lt;a &amp; &quot;b&quot;&gt;');
    expect(svg).toContain('aria-label="T&lt;"');
    expect(svg).not.toContain('<script');
    expect(buildDiagramSvgDocument(layout, { title: 'T<' })).toBe(svg);
  });
});

describe('layoutColumns', () => {
  it('centres short columns and routes links left to right', async () => {
    const { layoutColumns } = await import('./diagramLayout');
    const box = (id: string) => ({ id, label: id, kind: 'element' });
    const layout = layoutColumns(
      [[box('a')], [box('c')], [box('x'), box('y'), box('z')]],
      [
        { from: 'a', to: 'c' },
        { from: 'c', to: 'y' },
      ],
    );
    const by = new Map(layout.boxes.map((b) => [b.id, b]));
    expect(by.get('a')?.x).toBeLessThan(by.get('c')?.x ?? 0);
    expect(by.get('y')?.y).toBe(by.get('c')?.y);
    expect(layout.links).toHaveLength(2);
    const link = layout.links[0];
    expect(link?.x1).toBe((by.get('a')?.x ?? 0) + (by.get('a')?.width ?? 0));
    expect(link?.x2).toBe(by.get('c')?.x);
  });
});
