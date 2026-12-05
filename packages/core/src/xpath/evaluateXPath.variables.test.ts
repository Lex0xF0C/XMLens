import { describe, expect, it } from 'vitest';
import { evaluateXPath, type XPathEvalResult } from '../index';
import { buildXmlTree, type XNode } from './xmlTree';
import { evaluateParsed, isNodeSet, type XValue } from './xpath1Eval';
import { XPathError } from './xpath1Parser';

const DOC = `<?xml version="1.0"?>
<catalog xmlns:b="urn:books">
  <item id="i1" kind="book" price="10"><title>Alpha</title><b:tag>tech</b:tag></item>
  <item id="i2" kind="mag" price="20.5"><title>日本語の本</title><b:tag>jp</b:tag></item>
  <item id="i3" kind="book" price="5"><title>Gamma</title><b:tag>fiction</b:tag></item>
</catalog>`;

const LIMITS = { maxOps: 100_000 };

function scalarValue(r: XPathEvalResult): unknown {
  if (!r.ok || r.kind === 'nodeset') {
    throw new Error(`Expected scalar result, got: ${JSON.stringify(r)}`);
  }
  return r.value;
}

function nodePaths(r: XPathEvalResult): string[] {
  if (!r.ok || r.kind !== 'nodeset') {
    throw new Error(`Expected nodeset result, got: ${JSON.stringify(r)}`);
  }
  return r.nodes.map((n) => n.path);
}

function expectXPathErrorCode(fn: () => unknown, code: string, position?: number): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(XPathError);
  if (caught instanceof XPathError) {
    expect(caught.code).toBe(code);
    if (position !== undefined) {
      expect(caught.position).toBe(position);
    }
  }
}

describe('XPath 1.0 variables: evaluateXPath public API', () => {
  it('evaluates a bound string variable directly', () => {
    const r = evaluateXPath(DOC, '$title', { variables: { title: 'Hello XML' } });
    expect(r).toMatchObject({ ok: true, kind: 'string', value: 'Hello XML', text: 'Hello XML' });
  });

  it('evaluates bound number variables including zero, negative, float, NaN, and Infinity', () => {
    expect(evaluateXPath(DOC, '$n', { variables: { n: 42.5 } })).toMatchObject({
      ok: true,
      kind: 'number',
      value: 42.5,
      text: '42.5',
    });
    expect(evaluateXPath(DOC, '$n', { variables: { n: 0 } })).toMatchObject({
      ok: true,
      kind: 'number',
      value: 0,
      text: '0',
    });
    expect(evaluateXPath(DOC, '$n', { variables: { n: -3.25 } })).toMatchObject({
      ok: true,
      kind: 'number',
      value: -3.25,
      text: '-3.25',
    });
    expect(evaluateXPath(DOC, '$n', { variables: { n: Number.NaN } })).toMatchObject({
      ok: true,
      kind: 'number',
      text: 'NaN',
    });
    expect(evaluateXPath(DOC, '$n', { variables: { n: Number.POSITIVE_INFINITY } })).toMatchObject({
      ok: true,
      kind: 'number',
      text: 'Infinity',
    });
  });

  it('evaluates bound boolean variables directly', () => {
    expect(evaluateXPath(DOC, '$yes', { variables: { yes: true } })).toMatchObject({
      ok: true,
      kind: 'boolean',
      value: true,
      text: 'true',
    });
    expect(evaluateXPath(DOC, '$no', { variables: { no: false } })).toMatchObject({
      ok: true,
      kind: 'boolean',
      value: false,
      text: 'false',
    });
  });

  it('uses number variables in arithmetic expressions', () => {
    const vars = { a: 7, b: 3, offset: 1.5 };
    expect(scalarValue(evaluateXPath(DOC, '$a + $b * 2 - $offset', { variables: vars }))).toBe(
      11.5,
    );
    expect(scalarValue(evaluateXPath(DOC, '-$a mod $b', { variables: vars }))).toBe(-1);
    expect(scalarValue(evaluateXPath(DOC, '($a + 2) div $b', { variables: vars }))).toBe(3);
  });

  it('uses scalar variables in relational and equality comparisons', () => {
    const vars = { minPrice: 10, maxPrice: 20, targetKind: 'book', flag: false };
    expect(scalarValue(evaluateXPath(DOC, '$minPrice < $maxPrice', { variables: vars }))).toBe(
      true,
    );
    expect(scalarValue(evaluateXPath(DOC, '$targetKind = "book"', { variables: vars }))).toBe(true);
    expect(scalarValue(evaluateXPath(DOC, '$flag = false()', { variables: vars }))).toBe(true);
    expect(scalarValue(evaluateXPath(DOC, '//item/@price >= $maxPrice', { variables: vars }))).toBe(
      true,
    );
  });

  it('uses variables inside location path predicates and position checks', () => {
    expect(
      nodePaths(evaluateXPath(DOC, '//item[@id = $id]/title', { variables: { id: 'i2' } })),
    ).toEqual(['/catalog[1]/item[2]/title[1]']);
    expect(nodePaths(evaluateXPath(DOC, '//item[$pos]/@id', { variables: { pos: 3 } }))).toEqual([
      '/catalog[1]/item[3]/@id',
    ]);
    expect(
      nodePaths(
        evaluateXPath(DOC, '//item[@kind = $kind and @price > $min]', {
          variables: { kind: 'book', min: 6 },
        }),
      ),
    ).toEqual(['/catalog[1]/item[1]']);
  });

  it('uses variables as function arguments', () => {
    const vars = { pre: 'ID', sep: ':', val: 'i1', needle: 'Gam', numText: ' 12.5 ' };
    expect(scalarValue(evaluateXPath(DOC, 'concat($pre, $sep, $val)', { variables: vars }))).toBe(
      'ID:i1',
    );
    expect(
      nodePaths(evaluateXPath(DOC, '//item[contains(title, $needle)]', { variables: vars })),
    ).toEqual(['/catalog[1]/item[3]']);
    expect(scalarValue(evaluateXPath(DOC, 'number($numText) * 2', { variables: vars }))).toBe(25);
    expect(scalarValue(evaluateXPath(DOC, 'string-length($val)', { variables: vars }))).toBe(2);
  });

  it('handles CJK variable names and CJK string values', () => {
    const vars = { 検索語: '日本語', ラベル: '図書館' };
    expect(
      nodePaths(evaluateXPath(DOC, '//item[contains(title, $検索語)]', { variables: vars })),
    ).toEqual(['/catalog[1]/item[2]']);
    expect(
      scalarValue(evaluateXPath(DOC, 'concat($ラベル, ":", $検索語)', { variables: vars })),
    ).toBe('図書館:日本語');
  });

  it('treats variable names as case-sensitive', () => {
    const vars = { id: 'i1' };
    expect(nodePaths(evaluateXPath(DOC, '//item[@id = $id]', { variables: vars }))).toEqual([
      '/catalog[1]/item[1]',
    ]);
    expect(evaluateXPath(DOC, '//item[@id = $ID]', { variables: vars })).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_VARIABLE',
      position: 13,
    });
  });

  it('returns XPATH_TYPE when scalar variables are used where a node-set is required', () => {
    const vars = { s: 'abc', n: 1, flag: true };
    for (const expr of ['$n[1]', '$s/child', 'count($s)', '$flag | //item']) {
      expect(evaluateXPath(DOC, expr, { variables: vars })).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_TYPE',
      });
    }
  });

  it('returns XPATH_UNDEFINED_VARIABLE when variables option is omitted, empty, or missing key', () => {
    expect(evaluateXPath(DOC, '$missing')).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_VARIABLE',
      position: 0,
    });
    expect(evaluateXPath(DOC, '$missing', { variables: {} })).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_VARIABLE',
      position: 0,
    });
    expect(evaluateXPath(DOC, '1 + $missing', { variables: { other: 1 } })).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_VARIABLE',
      position: 4,
    });
  });

  it('rejects prefixed variable names ($p:x) cleanly with XPATH_UNDEFINED_VARIABLE', () => {
    expect(
      evaluateXPath(DOC, '$b:x', {
        namespaces: { b: 'urn:books' },
        variables: { x: 'tech' },
      }),
    ).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_VARIABLE',
      position: 0,
    });
  });

  it('returns XPATH_SYNTAX for bare "$" or invalid variable start characters', () => {
    for (const expr of ['$', '$ ', '$1', '$ + 1']) {
      expect(evaluateXPath(DOC, expr, { variables: { x: 1 } })).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_SYNTAX',
      });
    }
  });

  it('does not treat Object.prototype properties as defined variables', () => {
    const vars = { safe: 'ok' };
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
      expect(evaluateXPath(DOC, `$${name}`, { variables: vars })).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_UNDEFINED_VARIABLE',
      });
    }
  });

  it('resolves own prototype-named keys safely without prototype pollution', () => {
    const ownVars: Record<string, string | number | boolean> = {
      constructor: 'ctor-val',
      toString: 'str-val',
      hasOwnProperty: 99,
    };
    Object.defineProperty(ownVars, '__proto__', {
      value: 'proto-own',
      enumerable: true,
      configurable: true,
      writable: true,
    });

    expect(scalarValue(evaluateXPath(DOC, '$constructor', { variables: ownVars }))).toBe(
      'ctor-val',
    );
    expect(scalarValue(evaluateXPath(DOC, '$toString', { variables: ownVars }))).toBe('str-val');
    expect(scalarValue(evaluateXPath(DOC, '$hasOwnProperty', { variables: ownVars }))).toBe(99);
    expect(scalarValue(evaluateXPath(DOC, '$__proto__', { variables: ownVars }))).toBe('proto-own');

    const nullProtoVars = Object.assign(Object.create(null) as Record<string, string>, {
      toString: 'null-proto-str',
    });
    expect(scalarValue(evaluateXPath(DOC, '$toString', { variables: nullProtoVars }))).toBe(
      'null-proto-str',
    );
  });

  it('does not mutate the caller variables record', () => {
    const vars = Object.freeze({ id: 'i1', limit: 15 });
    const res = evaluateXPath(DOC, '//item[@id = $id and @price < $limit]', { variables: vars });
    expect(nodePaths(res)).toEqual(['/catalog[1]/item[1]']);
    expect(vars).toEqual({ id: 'i1', limit: 15 });
  });

  it('combines namespaces and variables in queries', () => {
    const res = evaluateXPath(DOC, '//ns:tag[. = $tag]/../@id', {
      namespaces: { ns: 'urn:books' },
      variables: { tag: 'jp' },
    });
    expect(nodePaths(res)).toEqual(['/catalog[1]/item[2]/@id']);
  });
});

describe('XPath 1.0 variables: evaluateParsed low-level API', () => {
  const tree = buildXmlTree(DOC, 1000);
  const ns = new Map<string, string>([
    ['xml', 'http://www.w3.org/XML/1998/namespace'],
    ['b', 'urn:books'],
  ]);

  const evalNodes = (expr: string, vars?: ReadonlyMap<string, XValue>): readonly XNode[] => {
    const v = evaluateParsed(expr, tree.document, tree.document, ns, LIMITS, vars);
    if (!isNodeSet(v)) {
      throw new Error(`Expected node-set, got ${typeof v}`);
    }
    return v;
  };

  it('remains backward compatible when variables map is omitted', () => {
    expect(evaluateParsed('count(//item)', tree.document, tree.document, ns, LIMITS)).toBe(3);
    expectXPathErrorCode(
      () => evaluateParsed('$x', tree.document, tree.document, ns, LIMITS),
      'XPATH_UNDEFINED_VARIABLE',
      0,
    );
  });

  it('supports scalar variables passed in a ReadonlyMap', () => {
    const vars = new Map<string, XValue>([
      ['kind', 'book'],
      ['minPrice', 8],
      ['allow', true],
    ]);
    const res = evalNodes('//item[@kind = $kind and @price >= $minPrice and $allow]', vars);
    expect(res.map((n) => n.attributes.find((a) => a.qname === 'id')?.value)).toEqual(['i1']);
  });

  it('returns node-set variables directly and feeds them into count() and sum()', () => {
    const books = evalNodes('//item[@kind = "book"]');
    const vars = new Map<string, XValue>([['books', books]]);

    expect(evalNodes('$books', vars)).toEqual(books);
    expect(evaluateParsed('count($books)', tree.document, tree.document, ns, LIMITS, vars)).toBe(2);
    expect(
      evaluateParsed('sum($books/@price)', tree.document, tree.document, ns, LIMITS, vars),
    ).toBe(15);
  });

  it('supports filter predicates on node-set variables ($nodes[...])', () => {
    const items = evalNodes('//item');
    const vars = new Map<string, XValue>([
      ['items', items],
      ['kind', 'book'],
    ]);

    const second = evalNodes('$items[2]', vars);
    expect(second.map((n) => n.attributes.find((a) => a.qname === 'id')?.value)).toEqual(['i2']);

    const lastBook = evalNodes('$items[@kind = $kind][last()]', vars);
    expect(lastBook.map((n) => n.attributes.find((a) => a.qname === 'id')?.value)).toEqual(['i3']);
  });

  it('supports path expressions starting with a node-set variable ($nodes/...)', () => {
    const items = evalNodes('//item');
    const vars = new Map<string, XValue>([['items', items]]);

    const titles = evalNodes('$items/title/text()', vars);
    expect(titles.map((n) => n.value)).toEqual(['Alpha', '日本語の本', 'Gamma']);

    const tags = evalNodes('$items[2]//b:tag/text()', vars);
    expect(tags.map((n) => n.value)).toEqual(['jp']);

    const attrs = evalNodes('$items/@id', vars);
    expect(attrs.map((n) => n.value)).toEqual(['i1', 'i2', 'i3']);
  });

  it('supports unions and existential comparisons on node-set variables', () => {
    const first = evalNodes('//item[1]');
    const third = evalNodes('//item[3]');
    const vars = new Map<string, XValue>([
      ['first', first],
      ['third', third],
      ['all', evalNodes('//item')],
    ]);

    const combined = evalNodes('$third | $first', vars);
    expect(combined.map((n) => n.attributes.find((a) => a.qname === 'id')?.value)).toEqual([
      'i1',
      'i3',
    ]);
    expect(
      evaluateParsed('$all/title = "Gamma"', tree.document, tree.document, ns, LIMITS, vars),
    ).toBe(true);
    expect(
      evaluateParsed('$all/title != "Alpha"', tree.document, tree.document, ns, LIMITS, vars),
    ).toBe(true);
    expect(
      evaluateParsed('$first/title = $third/title', tree.document, tree.document, ns, LIMITS, vars),
    ).toBe(false);
  });

  it('handles empty node-set variables per XPath 1.0 semantics', () => {
    const empty: readonly XNode[] = [];
    const vars = new Map<string, XValue>([['none', empty]]);

    expect(evalNodes('$none', vars)).toEqual([]);
    expect(evalNodes('$none/title', vars)).toEqual([]);
    expect(evaluateParsed('count($none)', tree.document, tree.document, ns, LIMITS, vars)).toBe(0);
    expect(
      evaluateParsed('$none = "anything"', tree.document, tree.document, ns, LIMITS, vars),
    ).toBe(false);
    expect(evaluateParsed('boolean($none)', tree.document, tree.document, ns, LIMITS, vars)).toBe(
      false,
    );
  });

  it('does not mutate caller ReadonlyMap or frozen node-set arrays', () => {
    const frozenNodes = Object.freeze([...evalNodes('//item')]);
    const vars = new Map<string, XValue>([['items', frozenNodes]]);
    const beforeSize = vars.size;

    const filtered = evalNodes('$items[@kind = "book"]', vars);
    const unioned = evalNodes('$items[3] | $items[1]', vars);

    expect(filtered).toHaveLength(2);
    expect(unioned).toHaveLength(2);
    expect(frozenNodes).toHaveLength(3);
    expect(vars.size).toBe(beforeSize);
    expect(vars.get('items')).toBe(frozenNodes);
  });

  it('throws XPATH_UNDEFINED_VARIABLE for empty Map and for prefixed variable names even if in Map', () => {
    const emptyVars = new Map<string, XValue>();
    expectXPathErrorCode(
      () => evaluateParsed('$missing', tree.document, tree.document, ns, LIMITS, emptyVars),
      'XPATH_UNDEFINED_VARIABLE',
      0,
    );

    const prefixedMap = new Map<string, XValue>([['b:tag', 'tech']]);
    expectXPathErrorCode(
      () => evaluateParsed('$b:tag', tree.document, tree.document, ns, LIMITS, prefixedMap),
      'XPATH_UNDEFINED_VARIABLE',
      0,
    );
  });

  it('enforces maxOps and deadline limits when evaluating expressions with variables', () => {
    const items = evalNodes('//item');
    const vars = new Map<string, XValue>([['items', items]]);

    expectXPathErrorCode(
      () =>
        evaluateParsed(
          '$items//title[$items/@price > 0]',
          tree.document,
          tree.document,
          ns,
          {
            maxOps: 5,
          },
          vars,
        ),
      'XPATH_LIMIT',
    );
    const largeTree = buildXmlTree(`<r>${'<i/>'.repeat(200)}</r>`, 1000);
    const largeItems = evaluateParsed('//i', largeTree.document, largeTree.document, ns, LIMITS);
    const largeVars = new Map<string, XValue>([['items', largeItems]]);
    expectXPathErrorCode(
      () =>
        evaluateParsed(
          '$items[$items/following-sibling::i]',
          largeTree.document,
          largeTree.document,
          ns,
          { maxOps: 100_000, deadline: Date.now() - 10 },
          largeVars,
        ),
      'XPATH_LIMIT',
    );
  });

  it('evaluates variables relative to a non-root contextNode', () => {
    const secondItem = evalNodes('//item[2]')[0];
    expect(secondItem).toBeDefined();
    if (!secondItem) {
      return;
    }
    const vars = new Map<string, XValue>([['expectedKind', 'mag']]);
    expect(
      evaluateParsed('@kind = $expectedKind', tree.document, secondItem, ns, LIMITS, vars),
    ).toBe(true);
  });
});
