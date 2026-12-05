import { describe, expect, it } from 'vitest';
import { diffXml, type XmlDifference } from './diffXml';

function diffs(a: string, b: string, options = {}): readonly XmlDifference[] {
  const r = diffXml(a, b, options);
  if (!r.ok) {
    throw new Error(`diff failed: ${r.reason} (${r.side})`);
  }
  return r.differences;
}

describe('diffXml', () => {
  it('reports no differences for identical documents', () => {
    const r = diffXml('<a x="1"><b/>t</a>', '<a x="1"><b/>t</a>');
    expect(r).toMatchObject({ ok: true, equal: true, differences: [] });
  });

  it('ignores attribute order, namespace prefixes, whitespace, comments, and declarations', () => {
    const left = `<?xml version="1.0"?>
<p:r xmlns:p="urn:x" a="1" b="2">
  <p:c>hello   world</p:c><!-- note -->
</p:r>`;
    const right = `<q:r b="2" a="1" xmlns:q="urn:x"><q:c>hello world</q:c></q:r>`;
    expect(diffs(left, right)).toEqual([]);
  });

  it('reports whitespace and comment differences when those options are off', () => {
    expect(diffs('<a>x y</a>', '<a>x  y</a>', { ignoreWhitespace: false })).toHaveLength(1);
    expect(diffs('<a><!--1--></a>', '<a><!--2--></a>', { ignoreComments: false })[0]).toMatchObject(
      { kind: 'changed', nodeType: 'comment', leftValue: '1', rightValue: '2' },
    );
    expect(diffs('<a>x  y</a>', '<a>x y</a>', { ignoreWhitespace: true })).toEqual([]);
  });

  it('keeps whitespace significant inside xml:space="preserve"', () => {
    const d = diffs(
      '<a xml:space="preserve"><b>x  y</b></a>',
      '<a xml:space="preserve"><b>x y</b></a>',
    );
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: 'changed', nodeType: 'text', path: '/a[1]/b[1]/text()[1]' });
  });

  it('reports attribute added, removed, and changed with paths and spans', () => {
    const left = '<a x="1" y="2"/>';
    const right = '<a x="9" z="3"/>';
    const d = diffs(left, right);
    expect(d.map((x) => [x.kind, x.nodeType, x.path])).toEqual([
      ['changed', 'attribute', '/a[1]/@x'],
      ['removed', 'attribute', '/a[1]/@y'],
      ['added', 'attribute', '/a[1]/@z'],
    ]);
    expect(left.slice(d[0]?.left?.offset, d[0]?.left?.endOffset)).toBe('x="1"');
    expect(right.slice(d[2]?.right?.offset, d[2]?.right?.endOffset)).toBe('z="3"');
    expect(d[2]?.anchorOffset).toBe(0);
  });

  it('reports a changed text value with its path', () => {
    const d = diffs('<r><i>a</i><i>b</i></r>', '<r><i>a</i><i>c</i></r>');
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      kind: 'changed',
      nodeType: 'text',
      path: '/r[1]/i[2]/text()[1]',
      leftValue: 'b',
      rightValue: 'c',
    });
  });

  it('does not shift matches when a sibling is inserted at the front', () => {
    const d = diffs('<r><i>a</i><i>b</i></r>', '<r><i>z</i><i>a</i><i>b</i></r>');
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      kind: 'added',
      nodeType: 'element',
      name: 'i',
      path: '/r[1]/i[1]',
    });
  });

  it('reports removed elements and pairs same-named elements inside a gap', () => {
    const d = diffs('<r><a/><b>1</b><c/></r>', '<r><a/><b>2</b></r>');
    expect(d.map((x) => [x.kind, x.nodeType, x.path])).toEqual([
      ['changed', 'text', '/r[1]/b[1]/text()[1]'],
      ['removed', 'element', '/r[1]/c[1]'],
    ]);
  });

  it('treats different namespaces as different elements and different roots as replacement', () => {
    expect(diffs('<a xmlns="urn:1"/>', '<a xmlns="urn:2"/>').map((x) => x.kind)).toEqual([
      'removed',
      'added',
    ]);
    expect(diffs('<a/>', '<b/>').map((x) => x.kind)).toEqual(['removed', 'added']);
  });

  it('handles CJK text and CDATA/entities as plain text', () => {
    expect(diffs('<a>日本語</a>', '<a>日本<![CDATA[語]]></a>')).toEqual([]);
    expect(diffs('<a>&lt;</a>', '<a><![CDATA[<]]></a>')).toEqual([]);
    expect(diffs('<a>日本語</a>', '<a>日本人</a>')).toHaveLength(1);
  });

  it('can ignore processing instructions', () => {
    expect(diffs('<a><?t x?></a>', '<a/>', { ignoreProcessingInstructions: true })).toEqual([]);
    expect(diffs('<a><?t x?></a>', '<a/>')[0]).toMatchObject({ kind: 'removed', nodeType: 'pi' });
  });

  it('rejects documents that are not well-formed and names the side', () => {
    expect(diffXml('<a>', '<a/>')).toMatchObject({
      ok: false,
      reason: 'not-well-formed',
      side: 'left',
    });
    expect(diffXml('<a/>', '<a><b></a>')).toMatchObject({
      ok: false,
      reason: 'not-well-formed',
      side: 'right',
    });
  });

  it('caps differences and node counts', () => {
    const many = (n: number) =>
      `<r>${Array.from({ length: n }, (_, i) => `<i>${i}</i>`).join('')}</r>`;
    const r = diffXml(many(50), many(50).replace(/<i>/g, '<j>').replace(/<\/i>/g, '</j>'), {
      maxDifferences: 10,
    });
    expect(r).toMatchObject({ ok: true, truncated: true });
    expect(diffXml(many(50), many(50), { maxNodes: 5 })).toMatchObject({
      ok: false,
      reason: 'too-large',
    });
  });

  it('scales to a few thousand siblings with a single change', () => {
    const doc = (mid: string) =>
      `<r>${Array.from({ length: 5000 }, (_, i) => `<i id="${i}">${i === 2500 ? mid : i}</i>`).join('')}</r>`;
    const started = Date.now();
    const d = diffs(doc('a'), doc('b'));
    expect(d).toHaveLength(1);
    expect(d[0]?.path).toBe('/r[1]/i[2501]/text()[1]');
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
