import { describe, expect, it } from 'vitest';
import { layoutRailroad, type RailBox, type RailNode } from './railroad';

const box = (id: string): RailNode => ({ kind: 'box', id, label: id, style: 'element' });

describe('layoutRailroad', () => {
  it('lays a sequence out left to right on one rail', () => {
    const l = layoutRailroad({ kind: 'seq', items: [box('a'), box('b'), box('c')] });
    expect(l.boxes.map((b) => b.id)).toEqual(['a', 'b', 'c']);
    const [a, b, c] = l.boxes as [RailBox, RailBox, RailBox];
    expect(a.y).toBe(b.y);
    expect(b.x).toBeGreaterThan(a.x + a.w);
    expect(c.x).toBeGreaterThan(b.x + b.w);
    expect(l.width).toBeGreaterThan(c.x + c.w);
  });

  it('stacks choice lanes and adds bypass and loop for repetition', () => {
    const l = layoutRailroad({
      kind: 'repeat',
      optional: true,
      loop: true,
      label: '0..∞',
      item: { kind: 'choice', items: [box('x'), box('y')] },
    });
    const [x, y] = l.boxes as [RailBox, RailBox];
    expect(y.y).toBeGreaterThan(x.y);
    expect(x.x).toBe(y.x);
    expect(l.labels).toEqual([expect.objectContaining({ text: '0..∞' })]);
    expect(l.paths.length).toBeGreaterThan(6);
    expect(l.height).toBeGreaterThan(y.y + y.h);
  });

  it('reports truncation past the box limit', () => {
    const many: RailNode = {
      kind: 'seq',
      items: Array.from({ length: 10 }, (_, i) => box(`n${i}`)),
    };
    expect(layoutRailroad(many, { maxBoxes: 4 }).truncated).toBe(true);
    expect(layoutRailroad(many).truncated).toBe(false);
  });
});
