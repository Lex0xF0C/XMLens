import { evaluateXPath } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import { evaluateXPath31 } from './xpath31Engine';

const XML = `<?xml version="1.0"?>
<lib xmlns:a="urn:a"><book id="b1" a:lang="ja"><t>一</t><p>10</p></book><book id="b2"><t>Two</t><p>20</p></book><!--c--></lib>`;

function nodes(expr: string): string[] {
  const r = evaluateXPath31(XML, expr);
  if (!r.ok || r.kind !== 'nodeset') throw new Error(JSON.stringify(r));
  return r.nodes.map((n) => n.path);
}

describe('evaluateXPath31', () => {
  it('matches the 1.0 engine on shared path expressions', () => {
    for (const expr of [
      '/lib/book',
      '//book[@id="b2"]/t',
      '//book[p > 10]',
      '/lib/book[1]/following-sibling::book',
      '//t/text()',
      '//book/@id',
      '//comment()',
      '//t/parent::book/@id',
      '/lib/book[last()]/preceding::t',
    ]) {
      const a = evaluateXPath(XML, expr);
      const b = evaluateXPath31(XML, expr);
      expect(a.ok && b.ok, expr).toBe(true);
      if (a.ok && b.ok && a.kind === 'nodeset' && b.kind === 'nodeset') {
        expect(
          b.nodes.map((n) => [n.path, n.startOffset, n.endOffset]),
          expr,
        ).toEqual(a.nodes.map((n) => [n.path, n.startOffset, n.endOffset]));
      }
    }
  });

  it('supports XPath 3.1 features', () => {
    const num = evaluateXPath31(XML, 'sum(//p ! xs:integer(.))');
    expect(num).toMatchObject({ ok: true, kind: 'number', value: 30 });
    expect(evaluateXPath31(XML, 'string-join(//t, "|")')).toMatchObject({
      kind: 'string',
      value: '一|Two',
    });
    expect(evaluateXPath31(XML, '"a" || "b"')).toMatchObject({ kind: 'string', value: 'ab' });
    const seq = evaluateXPath31(XML, 'for $b in //book return string($b/@id)');
    expect(seq).toMatchObject({ ok: true, kind: 'sequence', total: 2 });
    const map = evaluateXPath31(XML, 'map { "n": count(//book) }');
    expect(map).toMatchObject({ ok: true, kind: 'sequence' });
    expect(map.ok && map.kind === 'sequence' && map.items[0]).toMatchObject({
      type: 'map',
      text: '{"n":2}',
    });
    expect(evaluateXPath31(XML, 'let $x := 2 return $x * 3')).toMatchObject({ value: 6 });
  });

  it('binds namespace prefixes from the root and from options', () => {
    expect(nodes('//book/@a:lang')).toEqual(['/lib[1]/book[1]/@a:lang']);
    expect(evaluateXPath31(XML, '//x:book')).toMatchObject({
      ok: false,
      code: 'XPATH_UNBOUND_PREFIX',
    });
    const bound = evaluateXPath31(XML, '//x:book/@id', { namespaces: { x: '' } });
    expect(bound.ok).toBe(true);
  });

  it('reports errors with mapped codes and rejects non-well-formed input', () => {
    expect(evaluateXPath31(XML, '//book[')).toMatchObject({ ok: false, code: 'XPATH_SYNTAX' });
    expect(evaluateXPath31(XML, 'nope:f()')).toMatchObject({ ok: false });
    expect(evaluateXPath31('<a>', '/a')).toMatchObject({ ok: false, reason: 'not-well-formed' });
  });
});
