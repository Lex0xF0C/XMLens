import { describe, expect, it } from 'vitest';
import { evaluateXPath, type XPathEvalResult } from '../index';

const EMPTY_DOC = '<r/>';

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

function text(r: XPathEvalResult): string {
  if (!r.ok || r.kind === 'nodeset') {
    throw new Error(`not a scalar: ${JSON.stringify(r)}`);
  }
  return r.text;
}

const evScalar = (expr: string, xml = EMPTY_DOC): XPathEvalResult => evaluateXPath(xml, expr);

describe('evaluateXPath edge cases: 1. numbers and arithmetic (XPath 1.0 §3.5, §4.2, §4.4)', () => {
  it('formats NaN, Infinity, -Infinity, and -0 via string() per XPath 1.0 §4.2', () => {
    expect(value(evScalar('string(0 div 0)'))).toBe('NaN');
    expect(value(evScalar('string(1 div 0)'))).toBe('Infinity');
    expect(value(evScalar('string(-1 div 0)'))).toBe('-Infinity');
    expect(value(evScalar('string(-0)'))).toBe('0');
    // XPath 1.0 §3.5 preserves IEEE 754 negative zero on unary negation.
    expect(value(evScalar('1 div -0'))).toBe(Number.NEGATIVE_INFINITY);
  });

  it('formats very small decimals without scientific notation per XPath 1.0 §4.2', () => {
    expect(value(evScalar('string(1 div 10000000)'))).toBe('0.0000001');
  });

  it('converts strings, booleans, and empty node-sets via number() per XPath 1.0 §4.4', () => {
    expect(value(evScalar('number("")'))).toBeNaN();
    expect(value(evScalar('number("   \t\r\n  ")'))).toBeNaN();
    expect(value(evScalar('number(" 12 ")'))).toBe(12);
    expect(value(evScalar('number("  -3.5  ")'))).toBe(-3.5);
    expect(value(evScalar('number(".25")'))).toBe(0.25);
    // XPath 1.0 §3.7 Number lexical rule disallows exponent notation and `+` signs.
    expect(value(evScalar('number("1e2")'))).toBeNaN();
    expect(value(evScalar('number("+12")'))).toBeNaN();
    expect(value(evScalar('number(true())'))).toBe(1);
    expect(value(evScalar('number(false())'))).toBe(0);
    expect(value(evScalar('number(/r/missing)'))).toBeNaN();
  });

  it('rounds halves toward +Infinity and handles infinities/NaN per XPath 1.0 §4.4', () => {
    expect(value(evScalar('round(2.5)'))).toBe(3);
    expect(value(evScalar('round(1.5)'))).toBe(2);
    expect(value(evScalar('round(-2.5)'))).toBe(-2);
    expect(value(evScalar('round(-1.5)'))).toBe(-1);
    expect(value(evScalar('round(0 div 0)'))).toBeNaN();
    expect(value(evScalar('round(1 div 0)'))).toBe(Number.POSITIVE_INFINITY);
    expect(value(evScalar('round(-1 div 0)'))).toBe(Number.NEGATIVE_INFINITY);
  });

  // W3C XPath 1.0 §4.4: `-0.5 <= n < 0` and `-0` round to IEEE 754 negative zero (`-0`),
  // while half-way ties round toward +Infinity.
  it('returns negative zero (-0) for round(-0.5), round(-0.4), and round(-0) per XPath 1.0 §4.4', () => {
    expect(Object.is(value(evScalar('round(-0.5)')), -0)).toBe(true);
    expect(value(evScalar('1 div round(-0.5)'))).toBe(Number.NEGATIVE_INFINITY);
    expect(Object.is(value(evScalar('round(-0.4)')), -0)).toBe(true);
    expect(value(evScalar('1 div round(-0.4)'))).toBe(Number.NEGATIVE_INFINITY);
    expect(Object.is(value(evScalar('round(-0)')), -0)).toBe(true);
    expect(value(evScalar('1 div round(-0)'))).toBe(Number.NEGATIVE_INFINITY);
    expect(Object.is(value(evScalar('round(0)')), 0)).toBe(true);
    expect(value(evScalar('1 div round(0)'))).toBe(Number.POSITIVE_INFINITY);
    expect(value(evScalar('round(-0.5001)'))).toBe(-1);
    expect(value(evScalar('round(0.5)'))).toBe(1);
    expect(value(evScalar('round(1.5)'))).toBe(2);
    expect(value(evScalar('round(2.5)'))).toBe(3);
    expect(value(evScalar('round(-1.5)'))).toBe(-1);
    expect(value(evScalar('round(-2.5)'))).toBe(-2);
  });

  it('computes floor() and ceiling() boundaries per XPath 1.0 §4.4', () => {
    expect(value(evScalar('floor(-1.1)'))).toBe(-2);
    expect(value(evScalar('floor(-1.0)'))).toBe(-1);
    expect(value(evScalar('floor(0 div 0)'))).toBeNaN();
    expect(value(evScalar('ceiling(-1.1)'))).toBe(-1);
    expect(value(evScalar('ceiling(1.1)'))).toBe(2);
    expect(Object.is(value(evScalar('ceiling(-0.5)')), -0)).toBe(true);
  });

  it('evaluates div and IEEE 754 truncating mod per XPath 1.0 §3.5', () => {
    expect(text(evScalar('1 div 0'))).toBe('Infinity');
    expect(text(evScalar('-1 div 0'))).toBe('-Infinity');
    expect(text(evScalar('0 div 0'))).toBe('NaN');
    expect(value(evScalar('5 mod -2'))).toBe(1);
    expect(value(evScalar('-5 mod 2'))).toBe(-1);
    expect(value(evScalar('-5 mod -2'))).toBe(-1);
  });
});

describe('evaluateXPath edge cases: 2. string functions (XPath 1.0 §4.2)', () => {
  it('follows W3C XPath 1.0 §4.2 rounding and interval examples for substring()', () => {
    expect(value(evScalar('substring("12345", 1.5, 2.6)'))).toBe('234');
    expect(value(evScalar('substring("12345", 0, 3)'))).toBe('12');
    expect(value(evScalar('substring("12345", 0)'))).toBe('12345');
    expect(value(evScalar('substring("12345", -42, 1 div 0)'))).toBe('12345');
    expect(value(evScalar('substring("12345", 0 div 0, 3)'))).toBe('');
    expect(value(evScalar('substring("12345", 1, 0 div 0)'))).toBe('');
    // -Infinity + Infinity = NaN, so no position satisfies p >= start && p < NaN.
    expect(value(evScalar('substring("12345", -1 div 0, 1 div 0)'))).toBe('');
  });

  it('deletes unmapped characters and honors first occurrence in translate() (§4.2)', () => {
    expect(value(evScalar('translate("bar", "abc", "ABC")'))).toBe('BAr');
    expect(value(evScalar('translate("--aaa--", "abc-", "ABC")'))).toBe('AAA');
    expect(value(evScalar('translate("aba", "aa", "XY")'))).toBe('XbX');
    expect(value(evScalar('translate("a-b-c", "-", "")'))).toBe('abc');
  });

  it('collapses tabs, CR, LF, and spaces in normalize-space() with and without args (§4.2)', () => {
    expect(value(evScalar('normalize-space(" \t\r\n a \n\t  b \r c \n ")'))).toBe('a b c');
    expect(value(evScalar('normalize-space(" \t\r\n ")'))).toBe('');
    expect(value(evScalar('normalize-space()', '<r>\n  hello\t world \n</r>'))).toBe('hello world');
  });

  it('counts Unicode characters (not UTF-16 code units) in string-length() and substring() (§4.2)', () => {
    // '😀' is U+1F600 (2 UTF-16 code units, 1 XML/Unicode character).
    expect(value(evScalar('string-length("😀日本語")'))).toBe(4);
    expect(value(evScalar('substring("😀日本語", 2, 2)'))).toBe('日本');
    expect(value(evScalar('string-length()', '<r>😀a</r>'))).toBe(2);
  });

  it('handles empty-string and missing-delimiter edge cases in starts-with/contains/substring-* (§4.2)', () => {
    expect(value(evScalar('contains("abc", "")'))).toBe(true);
    expect(value(evScalar('starts-with("abc", "")'))).toBe(true);
    expect(value(evScalar('substring-before("abc", "z")'))).toBe('');
    expect(value(evScalar('substring-after("abc", "z")'))).toBe('');
    expect(value(evScalar('substring-before("a=b=c", "=")'))).toBe('a');
    expect(value(evScalar('substring-after("a=b=c", "=")'))).toBe('b=c');
  });
});

describe('evaluateXPath edge cases: 3. comparisons (XPath 1.0 §3.4)', () => {
  const COMP_XML = `<r>
    <a>1</a>
    <a>2</a>
    <a>01</a>
    <b>2</b>
    <b>3</b>
    <bool>false</bool>
  </r>`;

  it('returns false when comparing an empty node-set with any node-set or scalar (§3.4)', () => {
    expect(value(evaluateXPath(COMP_XML, '/r/missing = /r/missing'))).toBe(false);
    expect(value(evaluateXPath(COMP_XML, '/r/missing != /r/a'))).toBe(false);
    expect(value(evaluateXPath(COMP_XML, '/r/missing < /r/a'))).toBe(false);
    expect(value(evaluateXPath(COMP_XML, '/r/missing = 0'))).toBe(false);
    expect(value(evaluateXPath(COMP_XML, '/r/missing != "anything"'))).toBe(false);
  });

  it('uses existential quantification where `!=` is not the negation of `=` (§3.4)', () => {
    expect(value(evaluateXPath(COMP_XML, '//a = 1'))).toBe(true);
    expect(value(evaluateXPath(COMP_XML, '//a != 1'))).toBe(true);
    expect(value(evaluateXPath(COMP_XML, '//a = //b'))).toBe(true);
    expect(value(evaluateXPath(COMP_XML, '//a != //b'))).toBe(true);
    expect(value(evaluateXPath(COMP_XML, '//a < //b'))).toBe(true);
    expect(value(evaluateXPath(COMP_XML, '//a > //b'))).toBe(false);
  });

  it('distinguishes node-set vs number, string, and boolean conversions (§3.4)', () => {
    expect(value(evaluateXPath(COMP_XML, '/r/a[3] = 1'))).toBe(true);
    expect(value(evaluateXPath(COMP_XML, '/r/a[3] = "1"'))).toBe(false);
    // Node-set vs boolean converts the node-set to boolean first (`true = false` -> false).
    expect(value(evaluateXPath(COMP_XML, '/r/bool = false()'))).toBe(false);
    expect(value(evaluateXPath(COMP_XML, '/r/missing = false()'))).toBe(true);
  });

  it('applies primitive comparison precedence rules per XPath 1.0 §3.4', () => {
    expect(value(evScalar('"1" = 1'))).toBe(true);
    expect(value(evScalar('"01" = 1'))).toBe(true);
    // Boolean precedence: string "false" is non-empty, so boolean("false") is true.
    expect(value(evScalar('true() = "false"'))).toBe(true);
    expect(value(evScalar('false() = 0'))).toBe(true);
    expect(value(evScalar('"10" < "2"'))).toBe(false);
  });
});

describe('evaluateXPath edge cases: 4. predicates and positions (XPath 1.0 §2.4, §3.2, §4.1)', () => {
  const PRED_XML = `<r>
    <g id="g1"><a id="a1"/></g>
    <g id="g2"><a id="a2"/><a id="a3"/><a id="a4"/></g>
    <g id="g3"><a id="a5"/><a id="a6"/></g>
  </r>`;

  it('distinguishes //a[2] (per parent) from (//a)[2] (global document order) (§2.4, §3.3)', () => {
    expect(nodes(evaluateXPath(PRED_XML, '//a[2]/@id'))).toEqual([
      '/r[1]/g[2]/a[2]/@id',
      '/r[1]/g[3]/a[2]/@id',
    ]);
    expect(nodes(evaluateXPath(PRED_XML, '(//a)[2]/@id'))).toEqual(['/r[1]/g[2]/a[1]/@id']);
  });

  it('evaluates reverse axes in proximity order then returns document order (§2.4, §3.2)', () => {
    expect(nodes(evaluateXPath(PRED_XML, '//a[@id="a3"]/ancestor::*'))).toEqual([
      '/r[1]',
      '/r[1]/g[2]',
    ]);
    expect(nodes(evaluateXPath(PRED_XML, '//a[@id="a3"]/ancestor::*[1]'))).toEqual(['/r[1]/g[2]']);
    expect(nodes(evaluateXPath(PRED_XML, '//a[@id="a3"]/ancestor::*[last()]'))).toEqual(['/r[1]']);
    expect(nodes(evaluateXPath(PRED_XML, '//a[@id="a3"]/preceding::a[1]/@id'))).toEqual([
      '/r[1]/g[2]/a[1]/@id',
    ]);
    expect(nodes(evaluateXPath(PRED_XML, '//a[@id="a3"]/preceding::a[last()]/@id'))).toEqual([
      '/r[1]/g[1]/a[1]/@id',
    ]);
    expect(nodes(evaluateXPath(PRED_XML, '//a[@id="a4"]/preceding-sibling::a[1]/@id'))).toEqual([
      '/r[1]/g[2]/a[2]/@id',
    ]);
  });

  it('evaluates chained predicates left-to-right with updated position() and last() (§2.4)', () => {
    expect(nodes(evaluateXPath(PRED_XML, '//g[@id="g2"]/a[position() >= 2][1]/@id'))).toEqual([
      '/r[1]/g[2]/a[2]/@id',
    ]);
    expect(nodes(evaluateXPath(PRED_XML, '//g[@id="g2"]/a[1][2]'))).toEqual([]);
    expect(nodes(evaluateXPath(PRED_XML, '//g[@id="g2"]/a[position() = last() - 1]/@id'))).toEqual([
      '/r[1]/g[2]/a[2]/@id',
    ]);
  });

  it('coerces numeric vs non-numeric predicate values per XPath 1.0 §2.4', () => {
    expect(nodes(evaluateXPath(PRED_XML, '//a[number("x")]'))).toEqual([]);
    expect(nodes(evaluateXPath(PRED_XML, '//a[0]'))).toEqual([]);
    expect(nodes(evaluateXPath(PRED_XML, '//g[2]/a[""]'))).toEqual([]);
    // Non-empty string predicate evaluates to true for every node.
    expect(nodes(evaluateXPath(PRED_XML, '//g[3]/a["0"]/@id'))).toEqual([
      '/r[1]/g[3]/a[1]/@id',
      '/r[1]/g[3]/a[2]/@id',
    ]);
    // g[1] has 1 `a` child (position() === 1), g[2] has 3 (2 !== 3), g[3] has 2 (3 !== 2).
    expect(nodes(evaluateXPath(PRED_XML, '//g[count(a)]/@id'))).toEqual(['/r[1]/g[1]/@id']);
  });
});

describe('evaluateXPath edge cases: 5. axes (XPath 1.0 §2.2, §2.5)', () => {
  // Compact XML (no indentation text nodes) keeps node() axis assertions exact.
  const AXES_XML = '<r xmlns:n="urn:n"><p><a id="k1"><c/></a><b id="k2"/></p><q/></r>';

  it('excludes ancestors, attributes, and namespaces from following and preceding (§2.2)', () => {
    expect(nodes(evaluateXPath(AXES_XML, '//c/following::node()'))).toEqual([
      '/r[1]/p[1]/b[1]',
      '/r[1]/q[1]',
    ]);
    expect(nodes(evaluateXPath(AXES_XML, '//c/preceding::node()'))).toEqual([]);
    expect(nodes(evaluateXPath(AXES_XML, '//q/preceding::node()'))).toEqual([
      '/r[1]/p[1]',
      '/r[1]/p[1]/a[1]',
      '/r[1]/p[1]/a[1]/c[1]',
      '/r[1]/p[1]/b[1]',
    ]);
    // From an attribute node, `following` starts after descendants of its owner element.
    expect(nodes(evaluateXPath(AXES_XML, '//a/@id/following::*'))).toEqual([
      '/r[1]/p[1]/b[1]',
      '/r[1]/q[1]',
    ]);
    expect(nodes(evaluateXPath(AXES_XML, '//b/@id/preceding::*'))).toEqual([
      '/r[1]/p[1]/a[1]',
      '/r[1]/p[1]/a[1]/c[1]',
    ]);
  });

  it('treats // as /descendant-or-self::node()/ (§2.5)', () => {
    expect(nodes(evaluateXPath(AXES_XML, '/descendant-or-self::node()/a/@id'))).toEqual(
      nodes(evaluateXPath(AXES_XML, '//a/@id')),
    );
    expect(nodes(evaluateXPath(AXES_XML, '(/descendant-or-self::node()/*)[3]'))).toEqual(
      nodes(evaluateXPath(AXES_XML, '(//*)[3]')),
    );
  });

  it('navigates parent via .. from attributes and returns empty on document root (§2.2, §2.5)', () => {
    expect(nodes(evaluateXPath(AXES_XML, '//a/@id/..'))).toEqual(['/r[1]/p[1]/a[1]']);
    expect(nodes(evaluateXPath(AXES_XML, '/..'))).toEqual([]);
  });

  it('distinguishes self::* (element principal node type) from . (self::node()) (§2.2, §2.3)', () => {
    expect(nodes(evaluateXPath(AXES_XML, '//a/@id/self::*'))).toEqual([]);
    expect(nodes(evaluateXPath(AXES_XML, '//a/@id/.'))).toEqual(['/r[1]/p[1]/a[1]/@id']);
    expect(nodes(evaluateXPath(AXES_XML, '//a/@id/self::node()'))).toEqual(['/r[1]/p[1]/a[1]/@id']);
    expect(nodes(evaluateXPath(AXES_XML, '//a/self::a'))).toEqual(['/r[1]/p[1]/a[1]']);
  });

  it('exposes namespace:: on elements, hides xmlns="", and is empty on non-elements (§2.2, §5.4)', () => {
    expect(nodes(evaluateXPath(AXES_XML, '/r/namespace::n'))).toEqual(['/r[1]/namespace::n']);
    expect(value(evaluateXPath(AXES_XML, 'string(/r/namespace::xml)'))).toBe(
      'http://www.w3.org/XML/1998/namespace',
    );
    expect(nodes(evaluateXPath(AXES_XML, '//a/@id/namespace::*'))).toEqual([]);
    expect(nodes(evaluateXPath(AXES_XML, '//r/namespace::n/..'))).toEqual(['/r[1]']);
    // Undeclaring default namespace removes the empty default binding from namespace::*.
    const undecl = '<r xmlns="urn:d"><c xmlns=""/></r>';
    expect(nodes(evaluateXPath(undecl, '/*[1]/c/namespace::*'))).toEqual([
      '/r[1]/c[1]/namespace::xml',
    ]);
  });
});

describe('evaluateXPath edge cases: 6. namespaces (XPath 1.0 §2.3, §4.1, §5.4)', () => {
  const NS_XML = `<d:root xmlns:d="urn:ex" xmlns:other="urn:other" xml:lang="ja">
    <d:item id="i1" other:code="C1"/>
    <plain xmlns="urn:default"><child kind="sub"/></plain>
  </d:root>`;

  it('matches same namespace URI across different query and document prefixes (§2.3)', () => {
    expect(nodes(evaluateXPath(NS_XML, '/q:root/q:item', { namespaces: { q: 'urn:ex' } }))).toEqual(
      ['/d:root[1]/d:item[1]'],
    );
    expect(
      nodes(
        evaluateXPath(NS_XML, '//q:item/@p:code', { namespaces: { q: 'urn:ex', p: 'urn:other' } }),
      ),
    ).toEqual(['/d:root[1]/d:item[1]/@other:code']);
  });

  it('does not apply default namespace to unprefixed element or attribute names (§2.3)', () => {
    expect(nodes(evaluateXPath(NS_XML, '//plain'))).toEqual([]);
    expect(nodes(evaluateXPath(NS_XML, '//child'))).toEqual([]);
    expect(
      nodes(
        evaluateXPath(NS_XML, '//def:plain/def:child/@kind', {
          namespaces: { def: 'urn:default' },
        }),
      ),
    ).toEqual(['/d:root[1]/plain[1]/child[1]/@kind']);
    expect(
      nodes(evaluateXPath(NS_XML, '//def:plain/@kind', { namespaces: { def: 'urn:default' } })),
    ).toEqual([]);
  });

  it('binds the implicit xml prefix without options.namespaces (XML Namespaces / XPath 1.0)', () => {
    expect(value(evaluateXPath(NS_XML, 'string(/d:root/@xml:lang)'))).toBe('ja');
    expect(nodes(evaluateXPath(NS_XML, '//*[@xml:lang="ja"]'))).toEqual(['/d:root[1]']);
  });

  it('computes local-name(), namespace-uri(), and name() across node kinds (§4.1)', () => {
    expect(value(evaluateXPath(NS_XML, 'local-name(/d:root)'))).toBe('root');
    expect(value(evaluateXPath(NS_XML, 'namespace-uri(/d:root)'))).toBe('urn:ex');
    expect(value(evaluateXPath(NS_XML, 'name(/d:root)'))).toBe('d:root');

    expect(
      value(
        evaluateXPath(NS_XML, 'local-name(//def:plain)', { namespaces: { def: 'urn:default' } }),
      ),
    ).toBe('plain');
    expect(
      value(
        evaluateXPath(NS_XML, 'namespace-uri(//def:plain)', { namespaces: { def: 'urn:default' } }),
      ),
    ).toBe('urn:default');
    expect(value(evaluateXPath(NS_XML, 'namespace-uri(//d:item/@id)'))).toBe('');
    expect(value(evaluateXPath(NS_XML, 'local-name(/d:root/namespace::d)'))).toBe('d');
    expect(value(evaluateXPath(NS_XML, 'local-name(/)'))).toBe('');
    expect(value(evaluateXPath(NS_XML, 'namespace-uri(/)'))).toBe('');
  });

  it('matches namespace wildcard prefix:* on elements and attributes (§2.3)', () => {
    expect(value(evaluateXPath(NS_XML, 'count(//q:*)', { namespaces: { q: 'urn:ex' } }))).toBe(2);
    expect(
      nodes(
        evaluateXPath(NS_XML, '//q:item/@o:*', { namespaces: { q: 'urn:ex', o: 'urn:other' } }),
      ),
    ).toEqual(['/d:root[1]/d:item[1]/@other:code']);
  });
});

describe('evaluateXPath edge cases: 7. node tests and string-value (XPath 1.0 §2.3, §5)', () => {
  const MIXED_XML = `<doc>
    <mix>alpha <!-- ignore -->beta<![CDATA[<&>]]><span><b> gamma</b></span><?pi arg?>!</mix>
    <empty/>
    <attrs a="x\ty\nz" crlf="x&#10;y" litcrlf="a&#13;b"/>
    <?t1 first data?>
    <?t2?>
  </doc>`;

  it('merges adjacent text and CDATA nodes into a single text() node (§5.7)', () => {
    expect(nodes(evaluateXPath(MIXED_XML, '/doc/mix/text()'))).toEqual([
      '/doc[1]/mix[1]/text()[1]',
      '/doc[1]/mix[1]/text()[2]',
      '/doc[1]/mix[1]/text()[3]',
    ]);
    expect(value(evaluateXPath(MIXED_XML, 'string(/doc/mix/text()[2])'))).toBe('beta<&>');
  });

  it('selects comments and processing instructions and computes their string-value (§5.5, §5.6)', () => {
    expect(value(evaluateXPath(MIXED_XML, 'string(//comment())'))).toBe(' ignore ');
    expect(value(evaluateXPath(MIXED_XML, 'count(//processing-instruction())'))).toBe(3);
    expect(value(evaluateXPath(MIXED_XML, 'string(//processing-instruction("t1"))'))).toBe(
      'first data',
    );
    expect(value(evaluateXPath(MIXED_XML, 'string(//processing-instruction("t2"))'))).toBe('');
  });

  it('distinguishes node() (elements, text, comments, PIs) from * (elements only) (§2.3)', () => {
    expect(value(evaluateXPath(MIXED_XML, 'count(/doc/mix/node())'))).toBe(6);
    expect(value(evaluateXPath(MIXED_XML, 'count(/doc/mix/*)'))).toBe(1);
  });

  it('normalizes literal tabs/LF in attributes while preserving character references (XML 1.0 §3.3.3)', () => {
    expect(value(evaluateXPath(MIXED_XML, 'string(/doc/attrs/@a)'))).toBe('x y z');
    expect(value(evaluateXPath(MIXED_XML, 'string(/doc/attrs/@crlf)'))).toBe('x\ny');
    expect(value(evaluateXPath(MIXED_XML, 'string(/doc/attrs/@litcrlf)'))).toBe('a\rb');
  });

  // XML 1.0 §2.11 + §3.3.3 (referenced by XPath 1.0 §5.3):
  // `\r\n` normalizes to `\n` before attribute-value whitespace (`\t`, `\n`, `\r`) maps to `#x20`,
  // whereas character references (`&#13;`, `&#10;`, `&#9;`) are decoded afterward and preserved.
  it('normalizes literal CRLF, CR, LF, and TAB in attributes to spaces while preserving char refs (XML 1.0 §2.11, §3.3.3)', () => {
    const xmlWithEols =
      '<r a="x\r\ny" b="x\ry" c="x\ny" d="x\ty" e="x\r\n\r\ny" f="x&#13;&#10;y"/>';
    expect(value(evaluateXPath(xmlWithEols, 'string(/r/@a)'))).toBe('x y');
    expect(value(evaluateXPath(xmlWithEols, 'string-length(/r/@a)'))).toBe(3);
    expect(value(evaluateXPath(xmlWithEols, 'string(/r/@b)'))).toBe('x y');
    expect(value(evaluateXPath(xmlWithEols, 'string(/r/@c)'))).toBe('x y');
    expect(value(evaluateXPath(xmlWithEols, 'string(/r/@d)'))).toBe('x y');
    expect(value(evaluateXPath(xmlWithEols, 'string(/r/@e)'))).toBe('x  y');
    expect(value(evaluateXPath(xmlWithEols, 'string(/r/@f)'))).toBe('x\r\ny');
  });

  // Additional spec divergence discovered while verifying XML 1.0 §2.11 (kept unfixed in this task
  // because normalizing raw input before tokenization affects UTF-16 source offsets):
  // - Spec (XML 1.0 §2.11, referenced by XPath 1.0 §5.7): literal `\r\n` and standalone `\r` in
  //   text and CDATA sections normalize to `#xA` (`\n`), so `<r>a\r\nb</r>` yields `'a\nb'`.
  // - Actual in buildXmlTree (`xmlTree.ts`): `text` and `cdata` tokens keep raw `\r\n` / `\r`
  //   verbatim (`'a\r\nb'`, `'a\rb'`).
  it.todo(
    'normalizes literal CRLF and CR in text/CDATA nodes to LF per XML 1.0 §2.11 (currently preserves raw CRLF/CR; deferred for offset-safe design)',
  );

  it('computes empty element and mixed-content string-values excluding comments and PIs (§5.2)', () => {
    expect(value(evaluateXPath(MIXED_XML, 'string(/doc/empty)'))).toBe('');
    expect(value(evaluateXPath(MIXED_XML, 'string(/doc/mix)'))).toBe('alpha beta<&> gamma!');
  });
});

describe('evaluateXPath edge cases: 8. structured error handling (no exceptions thrown)', () => {
  it('returns XPATH_SYNTAX for malformed expressions without throwing', () => {
    for (const expr of ['//', 'a[', '1 +', '@', 'a//', '"unterminated', 'child::']) {
      expect(evaluateXPath(EMPTY_DOC, expr)).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_SYNTAX',
      });
    }
  });

  it('returns XPATH_SYNTAX for unknown axes and invalid step targets', () => {
    expect(evaluateXPath(EMPTY_DOC, 'bogus::r')).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_SYNTAX',
    });
    expect(evaluateXPath(EMPTY_DOC, 'a/1')).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_SYNTAX',
    });
  });

  it('returns XPATH_ARITY for wrong argument counts without throwing', () => {
    for (const expr of [
      'position(1)',
      'last(1)',
      'concat("a")',
      'substring("a")',
      'substring("a", 1, 2, 3)',
      'round()',
      'name(a, b)',
    ]) {
      expect(evaluateXPath(EMPTY_DOC, expr)).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_ARITY',
      });
    }
  });

  it('returns XPATH_TYPE, XPATH_UNBOUND_PREFIX, and XPATH_EMPTY without throwing', () => {
    for (const expr of ['1 | /r', '1[1]', '1/r', 'local-name(1)', 'sum(1)']) {
      expect(evaluateXPath(EMPTY_DOC, expr)).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_TYPE',
      });
    }
    expect(evaluateXPath(EMPTY_DOC, '//missing:r')).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNBOUND_PREFIX',
    });
    expect(evaluateXPath(EMPTY_DOC, '  \t\r\n ')).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_EMPTY',
    });
  });
});

describe('evaluateXPath edge cases: 9. document order, deduplication, and id() (XPath 1.0 §3.3, §4.1)', () => {
  const ORDER_XML = `<r xml:id="root" id="root">
    <a id="n1"><x/></a>
    <b id="n2"/>
    <c id="n3"/>
  </r>`;

  it('deduplicates and sorts element unions in document order regardless of operand order (§3.3)', () => {
    expect(nodes(evaluateXPath(ORDER_XML, '//c | //a | //c | //b | //a'))).toEqual([
      '/r[1]/a[1]',
      '/r[1]/b[1]',
      '/r[1]/c[1]',
    ]);
  });

  it('preserves document order and uniqueness across mixed element and attribute unions (§3.3)', () => {
    expect(nodes(evaluateXPath(ORDER_XML, '//b/@id | //a | //b | //a/@id | //b/@id'))).toEqual([
      '/r[1]/a[1]',
      '/r[1]/a[1]/@id',
      '/r[1]/b[1]',
      '/r[1]/b[1]/@id',
    ]);
  });

  it('returns an empty node-set for id() when no DTD ID attribute declarations exist (§4.1, §5.2.1)', () => {
    const r = evaluateXPath(ORDER_XML, 'id("n1")');
    expect(r).toMatchObject({ ok: true, kind: 'nodeset', total: 0 });
    expect(value(evaluateXPath(ORDER_XML, 'count(id("root n1 n2"))'))).toBe(0);
    // Node-set argument evaluates cleanly without throwing and still returns empty node-set.
    expect(value(evaluateXPath(ORDER_XML, 'count(id(//a/@id))'))).toBe(0);
  });
});

describe('evaluateXPath edge cases: 10. CJK content, UTF-8 BOM, boolean()/lang(), and outer whitespace', () => {
  it('converts numbers, NaN, strings, and node-sets via boolean() per XPath 1.0 §4.3', () => {
    expect(value(evScalar('boolean(0)'))).toBe(false);
    expect(value(evScalar('boolean(-0)'))).toBe(false);
    expect(value(evScalar('boolean(0 div 0)'))).toBe(false);
    expect(value(evScalar('boolean(-1)'))).toBe(true);
    expect(value(evScalar('boolean("")'))).toBe(false);
    expect(value(evScalar('boolean("false")'))).toBe(true);
    expect(value(evScalar('boolean(/r/missing)'))).toBe(false);
    expect(value(evScalar('boolean(/r)'))).toBe(true);
  });

  it('resolves inherited xml:lang case-insensitively and overrides at closer ancestors (§4.3)', () => {
    const langXml = '<r xml:lang="JA-jp"><a xml:lang="en"><b/></a><c/></r>';
    expect(value(evaluateXPath(langXml, 'boolean(/r/a/b[lang("EN-us")])'))).toBe(false);
    expect(value(evaluateXPath(langXml, 'boolean(/r/a/b[lang("EN")])'))).toBe(true);
    expect(value(evaluateXPath(langXml, 'boolean(/r/a/b[lang("ja")])'))).toBe(false);
    expect(value(evaluateXPath(langXml, 'boolean(/r/c[lang("ja")])'))).toBe(true);
  });

  it('handles CJK element names, attribute values, and text predicates (XPath 1.0 §2.3, §4.2)', () => {
    const cjkXml =
      '<文書 題名="テスト記事"><節 番号="一">日本語のデータ</節><節 番号="二">漢字</節></文書>';
    expect(nodes(evaluateXPath(cjkXml, '/文書/節[@番号="一"]'))).toEqual(['/文書[1]/節[1]']);
    expect(value(evaluateXPath(cjkXml, 'string(/文書/@題名)'))).toBe('テスト記事');
    expect(value(evaluateXPath(cjkXml, 'contains(/文書/節[1], "日本語")'))).toBe(true);
    expect(value(evaluateXPath(cjkXml, 'string-length(/文書/節[2])'))).toBe(2);
    expect(value(evaluateXPath(cjkXml, 'substring(/文書/節[1], 1, 3)'))).toBe('日本語');
  });

  it('evaluates expressions and preserves source offsets on XML with UTF-8 BOM and whitespace', () => {
    const bomWithDecl =
      '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n  <root><item v="ok">値</item></root>\n  ';
    const r = evaluateXPath(bomWithDecl, '/root/item[@v="ok"]');
    expect(nodes(r)).toEqual(['/root[1]/item[1]']);
    if (r.ok && r.kind === 'nodeset') {
      const n = r.nodes[0];
      expect(bomWithDecl.slice(n?.startOffset, n?.endOffset)).toBe('<item v="ok">値</item>');
    }
    expect(value(evaluateXPath(bomWithDecl, 'string(/root/item)'))).toBe('値');

    const bomWithWhitespace = '\uFEFF   \n\t<root><item v="w">白</item></root> \r\n';
    expect(nodes(evaluateXPath(bomWithWhitespace, '/root/item[@v="w"]'))).toEqual([
      '/root[1]/item[1]',
    ]);
    expect(value(evaluateXPath(bomWithWhitespace, 'string(/root/item)'))).toBe('白');
  });
});
