import { describe, expect, it } from 'vitest';
import { evaluateXPath, type XPathEvalResult } from '../index';

const DOC = `<?xml version="1.0"?>
<lib xmlns:m="urn:meta" xmlns="urn:lib">
  <!-- c1 -->
  <book id="b1" m:rank="2"><title>A &amp; B</title><price>10</price></book>
  <book id="b2" m:rank="1"><title>日本語</title><price>20.5</price></book>
  <book id="b3"><title><![CDATA[<raw>]]></title><price>5</price></book>
  <?pi data?>
</lib>`;

const NS = { l: 'urn:lib' };

function nodes(r: XPathEvalResult): string[] {
  if (!r.ok || r.kind !== 'nodeset') {
    throw new Error(`not a node-set: ${JSON.stringify(r)}`);
  }
  return r.nodes.map((n) => n.path);
}

function value(r: XPathEvalResult): unknown {
  if (!r.ok || r.kind === 'nodeset') {
    throw new Error(`not a scalar: ${JSON.stringify(r)}`);
  }
  return r.value;
}

const ev = (expr: string, xml = DOC): XPathEvalResult =>
  evaluateXPath(xml, expr, { namespaces: NS });

describe('evaluateXPath: location paths', () => {
  it('selects elements with positional paths and source offsets', () => {
    const r = ev('/l:lib/l:book[2]/l:title');
    expect(nodes(r)).toEqual(['/lib[1]/book[2]/title[1]']);
    if (r.ok && r.kind === 'nodeset') {
      const n = r.nodes[0];
      expect(DOC.slice(n?.startOffset, n?.endOffset)).toBe('<title>日本語</title>');
      expect(n?.preview).toBe('日本語');
    }
  });

  it('treats unprefixed names as no-namespace (XPath 1.0)', () => {
    const r = ev('//book');
    expect(r.ok && r.kind === 'nodeset' && r.total).toBe(0);
    expect(ev('count(//l:book)')).toMatchObject({ value: 3 });
  });

  it('supports attributes, namespaced attributes, and predicates', () => {
    expect(nodes(ev('//l:book[@id="b2"]/@id'))).toEqual(['/lib[1]/book[2]/@id']);
    expect(nodes(ev('//l:book[@m:rank]/@m:rank'))).toEqual([
      '/lib[1]/book[1]/@m:rank',
      '/lib[1]/book[2]/@m:rank',
    ]);
    expect(nodes(ev('//l:book[l:price > 6][last()]/@id'))).toEqual(['/lib[1]/book[2]/@id']);
  });

  it('handles text(), comment(), processing-instruction(), merged CDATA', () => {
    expect(value(ev('string(//l:book[3]/l:title/text())'))).toBe('<raw>');
    expect(value(ev('string(//l:book[1]/l:title)'))).toBe('A & B');
    expect(nodes(ev('//comment()'))).toEqual(['/lib[1]/comment()[1]']);
    expect(nodes(ev('//processing-instruction("pi")'))).toEqual([
      "/lib[1]/processing-instruction('pi')[1]",
    ]);
  });

  it('supports axes in document order and reverse axes', () => {
    expect(nodes(ev('//l:book[@id="b2"]/following-sibling::l:book/@id'))).toEqual([
      '/lib[1]/book[3]/@id',
    ]);
    expect(nodes(ev('//l:book[@id="b2"]/preceding-sibling::l:book/@id'))).toEqual([
      '/lib[1]/book[1]/@id',
    ]);
    expect(nodes(ev('//l:price[.=20.5]/ancestor::*'))).toEqual(['/lib[1]', '/lib[1]/book[2]']);
    expect(nodes(ev('//l:price[.=20.5]/ancestor::*[1]'))).toEqual(['/lib[1]/book[2]']);
    expect(nodes(ev('(//l:title)[2]/following::l:price/text()'))).toEqual([
      '/lib[1]/book[2]/price[1]/text()[1]',
      '/lib[1]/book[3]/price[1]/text()[1]',
    ]);
    expect(value(ev('count(//l:book[3]/preceding::l:title)'))).toBe(2);
  });

  it('supports unions and wildcards', () => {
    expect(nodes(ev('//l:book[1]/l:price | //l:book[1]/l:title'))).toEqual([
      '/lib[1]/book[1]/title[1]',
      '/lib[1]/book[1]/price[1]',
    ]);
    expect(value(ev('count(/l:lib/*)'))).toBe(3);
    expect(value(ev('count(//l:*)'))).toBe(10);
    expect(value(ev('count(//m:*)'))).toBe(0);
  });

  it('exposes namespace nodes', () => {
    expect(value(ev('count(/l:lib/namespace::*)'))).toBe(3);
    expect(value(ev('string(/l:lib/namespace::m)'))).toBe('urn:meta');
  });
});

describe('evaluateXPath: expressions and functions', () => {
  it('evaluates arithmetic, comparisons, and boolean logic', () => {
    expect(value(ev('1 + 2 * 3 - 4 div 2'))).toBe(5);
    expect(value(ev('7 mod 3'))).toBe(1);
    expect(value(ev('-(2) * 3'))).toBe(-6);
    expect(value(ev('1 < 2 and 2 >= 2 or false()'))).toBe(true);
    expect(value(ev('sum(//l:price)'))).toBe(35.5);
    expect(value(ev('//l:price = 20.5'))).toBe(true);
    expect(value(ev('//l:price != 5'))).toBe(true);
    expect(value(ev('"a" = "b"'))).toBe(false);
    expect(value(ev('count(//l:book) * count(//l:book)'))).toBe(9);
  });

  it('implements the string library', () => {
    expect(value(ev('concat("a","b","c")'))).toBe('abc');
    expect(value(ev('substring("12345", 1.5, 2.6)'))).toBe('234');
    expect(value(ev('substring("12345", 0)'))).toBe('12345');
    expect(value(ev('substring-before("a=b","=")'))).toBe('a');
    expect(value(ev('substring-after("a=b","=")'))).toBe('b');
    expect(value(ev('normalize-space("  a   b ")'))).toBe('a b');
    expect(value(ev('translate("abc","abc","AB")'))).toBe('AB');
    expect(value(ev('string-length("日本語")'))).toBe(3);
    expect(value(ev('starts-with("abc","ab")'))).toBe(true);
    expect(value(ev('contains("abc","d")'))).toBe(false);
    expect(value(ev('name(/l:lib)'))).toBe('lib');
    expect(value(ev('local-name(//l:book[1]/@m:rank)'))).toBe('rank');
    expect(value(ev('namespace-uri(/l:lib)'))).toBe('urn:lib');
  });

  it('implements number conversions', () => {
    expect(value(ev('number("x")'))).toBeNaN();
    expect(value(ev('round(2.5)'))).toBe(3);
    expect(value(ev('round(-2.5)'))).toBe(-2);
    expect(value(ev('floor(1.9) + ceiling(1.1)'))).toBe(3);
    expect(ev('1 div 0')).toMatchObject({ kind: 'number', text: 'Infinity' });
    expect(ev('0.1 + 0.2')).toMatchObject({ kind: 'number', text: '0.30000000000000004' });
  });

  it('treats `*`, `div`, and `mod` as names where a step is expected', () => {
    const xml = '<r><div><mod>1</mod></div><x>2</x></r>';
    expect(value(evaluateXPath(xml, 'count(/r/*)'))).toBe(2);
    expect(value(evaluateXPath(xml, '/r/div/mod + 1'))).toBe(2);
    expect(value(evaluateXPath(xml, '/r/x * /r/x'))).toBe(4);
    expect(value(evaluateXPath(xml, '2 div 1'))).toBe(2);
  });

  it('evaluates lang()', () => {
    const xml = '<r xml:lang="en-US"><a/></r>';
    expect(value(evaluateXPath(xml, 'boolean(/r/a[lang("en")])'))).toBe(true);
    expect(value(evaluateXPath(xml, 'boolean(/r/a[lang("ja")])'))).toBe(false);
  });
});

describe('evaluateXPath: bindings, limits, and errors', () => {
  it('falls back to root-declared prefixes and lets options override them', () => {
    expect(value(evaluateXPath(DOC, 'count(//m:book)'))).toBe(0);
    expect(value(evaluateXPath(DOC, 'count(//x:book)', { namespaces: { x: 'urn:lib' } }))).toBe(3);
    const r = evaluateXPath(DOC, '1');
    expect(r.ok && r.rootNamespaces).toEqual([
      { prefix: 'm', uri: 'urn:meta' },
      { prefix: '', uri: 'urn:lib' },
    ]);
  });

  it('reports unbound prefixes, syntax errors, arity and unknown functions', () => {
    expect(evaluateXPath(DOC, '//z:a')).toMatchObject({ ok: false, code: 'XPATH_UNBOUND_PREFIX' });
    expect(evaluateXPath(DOC, '//a[')).toMatchObject({ ok: false, code: 'XPATH_SYNTAX' });
    expect(evaluateXPath(DOC, '//a[@id="x]')).toMatchObject({
      ok: false,
      code: 'XPATH_SYNTAX',
      position: 8,
    });
    expect(evaluateXPath(DOC, 'count()')).toMatchObject({ ok: false, code: 'XPATH_ARITY' });
    expect(evaluateXPath(DOC, 'foo()')).toMatchObject({
      ok: false,
      code: 'XPATH_UNKNOWN_FUNCTION',
    });
    expect(evaluateXPath(DOC, 'count(1)')).toMatchObject({ ok: false, code: 'XPATH_TYPE' });
    expect(evaluateXPath(DOC, '   ')).toMatchObject({ ok: false, code: 'XPATH_EMPTY' });
    expect(evaluateXPath(DOC, '$x')).toMatchObject({
      ok: false,
      code: 'XPATH_UNDEFINED_VARIABLE',
    });
    expect(evaluateXPath(DOC, '//')).toMatchObject({ ok: false, code: 'XPATH_SYNTAX' });
  });

  it('reports empty and not-well-formed documents', () => {
    expect(evaluateXPath('  ', '/a')).toEqual({ ok: false, reason: 'empty-document' });
    expect(evaluateXPath('<a>', '/a')).toMatchObject({ ok: false, reason: 'not-well-formed' });
  });

  it('truncates large result sets but reports the total', () => {
    const xml = `<r>${'<i/>'.repeat(50)}</r>`;
    const r = evaluateXPath(xml, '//i', { maxResults: 10 });
    expect(r).toMatchObject({ ok: true, kind: 'nodeset', total: 50, truncated: true });
    expect(r.ok && r.kind === 'nodeset' && r.nodes.length).toBe(10);
  });

  it('aborts on the operation limit and on deeply nested expressions', () => {
    const xml = `<r>${'<i/>'.repeat(200)}</r>`;
    expect(evaluateXPath(xml, '//i[//i[//i]]', { maxOps: 10_000 })).toMatchObject({
      ok: false,
      code: 'XPATH_LIMIT',
    });
    expect(evaluateXPath(xml, `${'('.repeat(500)}1${')'.repeat(500)}`)).toMatchObject({
      ok: false,
      code: 'XPATH_LIMIT',
    });
  });

  it('handles deep documents and keeps entity references unexpanded', () => {
    const deep = `${'<a>'.repeat(3000)}x${'</a>'.repeat(3000)}`;
    expect(value(evaluateXPath(deep, 'count(//a)'))).toBe(3000);
    const xml = '<!DOCTYPE r [<!ENTITY e "boom">]><r>&amp;</r>';
    expect(value(evaluateXPath(xml, 'string(/r)'))).toBe('&');
  });
});
