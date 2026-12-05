import { describe, expect, it } from 'vitest';
import { buildReferenceGraph } from './index';

describe('buildReferenceGraph', () => {
  it('links references to identifiers and flags broken links', () => {
    const r = buildReferenceGraph(
      `<doc xmlns:xlink="http://www.w3.org/1999/xlink">
  <sec eId="s1"/>
  <p><ref href="#s1"/><ref href="#nope"/><ref href="http://example.com/x"/><a xlink:href="#s1"/></p>
  <item idrefs="s1 zz" id="i1"/>
</doc>`,
    );
    if (!r.ok) throw new Error(r.reason);
    expect(r.targets.map((t) => t.id)).toEqual(['s1', 'i1']);
    expect(r.edges.filter((e) => e.resolved)).toHaveLength(3);
    expect(r.edges.filter((e) => !e.resolved).map((e) => e.targetId)).toEqual(['nope', 'zz']);
    expect(r.externalCount).toBe(1);
    const idrefs = r.edges.find((e) => e.attribute === 'idrefs');
    expect(idrefs?.sourceId).toBe('i1');
    expect(r.edges[0]?.range.line).toBe(3);
  });

  it('reports duplicate identifiers across id attributes', () => {
    const r = buildReferenceGraph('<d><a id="x"/><b xml:id="x"/><c eId="y"/></d>');
    if (!r.ok) throw new Error(r.reason);
    expect(r.duplicates).toHaveLength(1);
    expect(r.duplicates[0]?.id).toBe('x');
    expect(r.duplicates[0]?.ranges).toHaveLength(2);
  });

  it('handles errors, limits, and CJK ids', () => {
    expect(buildReferenceGraph('')).toEqual({ ok: false, reason: 'empty' });
    expect(buildReferenceGraph('<a>')).toEqual({ ok: false, reason: 'not-well-formed' });
    expect(buildReferenceGraph('<a><b/></a>', { maxNodes: 1 })).toEqual({
      ok: false,
      reason: 'limit',
    });
    const cjk = buildReferenceGraph('<d><a id="条1"/><r href="#条1"/></d>');
    expect(cjk.ok && cjk.edges[0]?.resolved).toBe(true);
    const capped = buildReferenceGraph('<d><r href="#a"/><r href="#b"/><r href="#c"/></d>', {
      maxReferences: 2,
    });
    expect(capped.ok && capped.truncated).toBe(true);
    expect(capped.ok && capped.edges).toHaveLength(2);
  });
});
