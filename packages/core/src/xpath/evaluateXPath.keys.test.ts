import { describe, expect, it } from 'vitest';
import { evaluateXPath, type XPathEvalResult } from '../index';
import { getKeyIndexBuildCount, type XPathKeyDefinition } from './keyIndex';
import { buildXmlTree, type XNode } from './xmlTree';
import {
  createKeyIndex,
  evaluateParsed,
  evaluateParsedWithStats,
  isNodeSet,
  type XValue,
} from './xpath1Eval';
import { XPathError } from './xpath1Parser';

const DOC = `<?xml version="1.0"?>
<lib xmlns:b="urn:books">
  <shelf name="tech">
    <book id="b1" cat="code" active="true" n="42">
      <title>Alpha</title>
      <tag>ts</tag>
      <tag>xml</tag>
    </book>
    <book id="b2" cat="code" active="false" n="7">
      <title>Beta</title>
      <tag>xml</tag>
      <tag>xml</tag>
    </book>
    <article id="a1" doi="10.1/x">
      <title>Gamma</title>
    </article>
  </shelf>
  <book id="b3" cat="essay" active="true">
    <title>Delta</title>
    <tag>writing</tag>
  </book>
</lib>`;

const LIMITS = { maxOps: 200_000 };

function nodePaths(r: XPathEvalResult): string[] {
  if (!r.ok || r.kind !== 'nodeset') {
    throw new Error(`Expected nodeset result, got: ${JSON.stringify(r)}`);
  }
  return r.nodes.map((n) => n.path);
}

function scalarValue(r: XPathEvalResult): unknown {
  if (!r.ok || r.kind === 'nodeset') {
    throw new Error(`Expected scalar result, got: ${JSON.stringify(r)}`);
  }
  return r.value;
}

function expectXPathError(fn: () => unknown, code: string): XPathError {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(XPathError);
  if (!(caught instanceof XPathError)) {
    throw new Error('Expected XPathError');
  }
  expect(caught.code).toBe(code);
  return caught;
}

describe('XPath 1.0 key() & key index: basic lookup and types', () => {
  const BASIC_KEYS: readonly XPathKeyDefinition[] = [
    { name: 'byId', match: 'book | article', use: '@id' },
    { name: 'byCat', match: 'book', use: '@cat' },
    { name: 'byNum', match: 'book', use: '@n' },
    { name: 'byActive', match: 'book', use: '@active' },
  ];

  it('returns matching nodes in document order for single and multiple matches', () => {
    expect(nodePaths(evaluateXPath(DOC, 'key("byId", "b3")', { keys: BASIC_KEYS }))).toEqual([
      '/lib[1]/book[1]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("byCat", "code")', { keys: BASIC_KEYS }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
      '/lib[1]/shelf[1]/book[2]',
    ]);
  });

  it('returns an empty node-set when no nodes match the key value', () => {
    expect(nodePaths(evaluateXPath(DOC, 'key("byId", "missing")', { keys: BASIC_KEYS }))).toEqual(
      [],
    );
  });

  it('takes the union in document order without duplicates when argument is a node-set', () => {
    expect(
      nodePaths(
        evaluateXPath(DOC, 'key("byId", //article/@id | //book/@id)', { keys: BASIC_KEYS }),
      ),
    ).toEqual([
      '/lib[1]/shelf[1]/book[1]',
      '/lib[1]/shelf[1]/book[2]',
      '/lib[1]/shelf[1]/article[1]',
      '/lib[1]/book[1]',
    ]);
    expect(
      nodePaths(evaluateXPath(DOC, 'key("byCat", //book/@cat)', { keys: BASIC_KEYS })),
    ).toEqual(['/lib[1]/shelf[1]/book[1]', '/lib[1]/shelf[1]/book[2]', '/lib[1]/book[1]']);
  });

  it('returns empty node-set when second argument is an empty node-set', () => {
    expect(
      nodePaths(evaluateXPath(DOC, 'key("byId", //nonexistent/@id)', { keys: BASIC_KEYS })),
    ).toEqual([]);
  });

  it('stringifies number and boolean second arguments per XSLT 1.0 §12.2', () => {
    expect(nodePaths(evaluateXPath(DOC, 'key("byNum", 42)', { keys: BASIC_KEYS }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("byActive", true())', { keys: BASIC_KEYS }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
      '/lib[1]/book[1]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("byActive", false())', { keys: BASIC_KEYS }))).toEqual(
      ['/lib[1]/shelf[1]/book[2]'],
    );
  });

  it('supports location path steps and filter predicates on key() results', () => {
    expect(
      scalarValue(
        evaluateXPath(DOC, 'string(key("byCat", "code")[2]/title)', { keys: BASIC_KEYS }),
      ),
    ).toBe('Beta');
  });
});

describe('XPath 1.0 key() & key index: allowed and disallowed match patterns', () => {
  it('supports relative, child-chain, descendant, root-absolute, and root patterns', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'relChain', match: 'shelf/book', use: '@id' },
      { name: 'descChain', match: '//shelf/book', use: '@id' },
      { name: 'absRoot', match: '/lib/book', use: '@id' },
      { name: 'docRoot', match: '/', use: 'name(/*)' },
    ];
    expect(nodePaths(evaluateXPath(DOC, 'key("relChain", "b2")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[2]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("descChain", "b1")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
    ]);
    // `/lib/book` must match only direct `<book>` child of `<lib>`, not `/lib/shelf/book`.
    expect(nodePaths(evaluateXPath(DOC, 'key("absRoot", "b1")', { keys }))).toEqual([]);
    expect(nodePaths(evaluateXPath(DOC, 'key("absRoot", "b3")', { keys }))).toEqual([
      '/lib[1]/book[1]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("docRoot", "lib")', { keys }))).toEqual(['/']);
  });

  it('supports union patterns (a | b), attribute patterns (@id), child::/attribute::, and predicates', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'attrs', match: '@id', use: '.' },
      { name: 'explicitAxes', match: 'child::shelf/attribute::name', use: '.' },
      { name: 'pred', match: 'book[@active = "true"]', use: '@id' },
      { name: 'posPred', match: 'book[1]', use: '@id' },
      { name: 'overlapUnion', match: 'book | book[@id]', use: '@id' },
    ];
    expect(nodePaths(evaluateXPath(DOC, 'key("attrs", "a1")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/article[1]/@id',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("explicitAxes", "tech")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/@name',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("pred", "b3")', { keys }))).toEqual([
      '/lib[1]/book[1]',
    ]);
    // Per-parent position[1]: book[1] under shelf AND book[1] directly under lib.
    expect(nodePaths(evaluateXPath(DOC, 'key("posPred", "b1")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("posPred", "b3")', { keys }))).toEqual([
      '/lib[1]/book[1]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("overlapUnion", "b1")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
    ]);
  });

  it('supports wildcard (*) and namespace-prefixed (ns:a) match patterns', () => {
    const nsXml = '<ns:root xmlns:ns="urn:test"><ns:item code="c1"/><other code="c1"/></ns:root>';
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'anyEl', match: '*', use: '@code' },
      { name: 'nsEl', match: 't:item', use: '@code' },
    ];
    expect(
      nodePaths(
        evaluateXPath(nsXml, 'key("anyEl", "c1")', { namespaces: { t: 'urn:test' }, keys }),
      ),
    ).toEqual(['/ns:root[1]/ns:item[1]', '/ns:root[1]/other[1]']);
    expect(
      nodePaths(evaluateXPath(nsXml, 'key("nsEl", "c1")', { namespaces: { t: 'urn:test' }, keys })),
    ).toEqual(['/ns:root[1]/ns:item[1]']);
  });

  it('supports text(), comment(), and processing-instruction() node tests in match patterns', () => {
    const xml = '<r><p>alpha</p><!--note--><?pi val="1"?></r>';
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'byText', match: 'p/text()', use: '.' },
      { name: 'byComment', match: 'comment()', use: '.' },
      { name: 'byPi', match: 'processing-instruction("pi")', use: '.' },
    ];
    expect(nodePaths(evaluateXPath(xml, 'key("byText", "alpha")', { keys }))).toEqual([
      '/r[1]/p[1]/text()[1]',
    ]);
    expect(nodePaths(evaluateXPath(xml, 'key("byComment", "note")', { keys }))).toEqual([
      '/r[1]/comment()[1]',
    ]);
    expect(nodePaths(evaluateXPath(xml, 'key("byPi", \'val="1"\')', { keys }))).toEqual([
      "/r[1]/processing-instruction('pi')[1]",
    ]);
  });

  it('rejects non-child/non-attribute axes and self/parent steps in match patterns', () => {
    for (const match of [
      'ancestor::book',
      'ancestor-or-self::book',
      'descendant::book',
      'descendant-or-self::book',
      'following::book',
      'following-sibling::book',
      'preceding::book',
      'self::book',
      '.',
      '..',
    ]) {
      expect(
        evaluateXPath(DOC, 'count(//book)', {
          keys: [{ name: 'bad', match, use: '@id' }],
        }),
        `pattern "${match}" should be rejected`,
      ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_SYNTAX' });
    }
  });

  it('rejects function calls (id, key) and parenthesized grouping in match patterns', () => {
    for (const match of [
      "id('b1')",
      "key('other', 'b1')",
      "id('b1')/title",
      "book[key('other', @id)]",
      '(book)',
      '(shelf/book)',
      '(book | article)/title',
      '(book)[1]',
      'book | (article)',
    ]) {
      expect(
        evaluateXPath(DOC, 'count(//book)', {
          keys: [{ name: 'bad', match, use: '@id' }],
        }),
        `pattern "${match}" should be rejected`,
      ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_SYNTAX' });
    }
  });

  it('rejects empty patterns and variable references anywhere in match patterns', () => {
    for (const match of ['', '   ', '$v', 'book[@id = $v]', 'shelf[$v]/book']) {
      expect(
        evaluateXPath(DOC, 'count(//book)', {
          keys: [{ name: 'bad', match, use: '@id' }],
        }),
        `pattern "${match}" should be rejected`,
      ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_SYNTAX' });
    }
  });

  it('reports XPATH_UNBOUND_PREFIX when match or use references an unbound namespace prefix', () => {
    expect(
      evaluateXPath(DOC, 'key("k", "1")', {
        keys: [{ name: 'k', match: 'unbound:book', use: '@id' }],
      }),
    ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_UNBOUND_PREFIX' });
    expect(
      evaluateXPath(DOC, 'key("k", "b1")', {
        keys: [{ name: 'k', match: 'book', use: 'unbound:tag' }],
      }),
    ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_UNBOUND_PREFIX' });
  });

  it('rejects prefixed or invalid key names and empty use expressions with XPATH_SYNTAX', () => {
    for (const name of ['p:k', '', '   ', '1bad', 'a b']) {
      expect(
        evaluateXPath(DOC, 'key("x", "1")', { keys: [{ name, match: 'book', use: '@id' }] }),
      ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_SYNTAX' });
    }
    expect(
      evaluateXPath(DOC, 'key("k", "1")', { keys: [{ name: 'k', match: 'book', use: '   ' }] }),
    ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_SYNTAX' });
  });
});

describe('XPath 1.0 key() & key index: multiple definitions and use semantics', () => {
  it('merges results across multiple definitions sharing the same key name', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'ref', match: 'book', use: '@id' },
      { name: 'ref', match: 'article', use: '@doi' },
      { name: 'ref', match: 'article', use: '@id' },
    ];
    expect(nodePaths(evaluateXPath(DOC, 'key("ref", "10.1/x")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/article[1]',
    ]);
    expect(
      nodePaths(evaluateXPath(DOC, 'key("ref", //book/@id | //article/@id)', { keys })),
    ).toEqual([
      '/lib[1]/shelf[1]/book[1]',
      '/lib[1]/shelf[1]/book[2]',
      '/lib[1]/shelf[1]/article[1]',
      '/lib[1]/book[1]',
    ]);
  });

  it('indexes every string-value when use evaluates to a node-set, deduplicating per node', () => {
    const keys: readonly XPathKeyDefinition[] = [{ name: 'byTag', match: 'book', use: 'tag' }];
    expect(nodePaths(evaluateXPath(DOC, 'key("byTag", "xml")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
      '/lib[1]/shelf[1]/book[2]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("byTag", "ts")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
    ]);
  });

  it('does not index a matched node when use evaluates to an empty node-set', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'byOptTag', match: 'book | article', use: 'tag' },
      { name: 'byStringTag', match: 'article', use: 'string(tag)' },
    ];
    // `<article>` has no `<tag>`, so empty node-set does not index under `""`.
    expect(nodePaths(evaluateXPath(DOC, 'key("byOptTag", "")', { keys }))).toEqual([]);
    // Scalar `string(tag)` evaluates to `""`, which DOES index under `""`.
    expect(nodePaths(evaluateXPath(DOC, 'key("byStringTag", "")', { keys }))).toEqual([
      '/lib[1]/shelf[1]/article[1]',
    ]);
  });

  it('converts scalar number and boolean use values to strings', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'byTagCount', match: 'book', use: 'count(tag)' },
      { name: 'isEssay', match: 'book', use: '@cat = "essay"' },
    ];
    expect(nodePaths(evaluateXPath(DOC, 'key("byTagCount", 2)', { keys }))).toEqual([
      '/lib[1]/shelf[1]/book[1]',
      '/lib[1]/shelf[1]/book[2]',
    ]);
    expect(nodePaths(evaluateXPath(DOC, 'key("isEssay", "true")', { keys }))).toEqual([
      '/lib[1]/book[1]',
    ]);
  });

  it('rejects self-referential cyclic key() inside use without crashing', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'loop', match: 'book', use: 'key("loop", @id)' },
    ];
    expect(evaluateXPath(DOC, 'key("loop", "b1")', { keys })).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_SYNTAX',
    });
  });
});

describe('XPath 1.0 key() & key index: errors and backward compatibility', () => {
  it('keeps key() returning XPATH_UNKNOWN_FUNCTION when keys option is omitted', () => {
    expect(evaluateXPath(DOC, 'key("byId", "b1")')).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNKNOWN_FUNCTION',
    });
  });

  it('returns XPATH_UNDEFINED_KEY for unknown key names when keys are enabled (even empty array)', () => {
    const keys: readonly XPathKeyDefinition[] = [{ name: 'byId', match: 'book', use: '@id' }];
    expect(evaluateXPath(DOC, 'key("missing", "b1")', { keys })).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_KEY',
    });
    expect(evaluateXPath(DOC, 'key("missing", //missing)', { keys: [] })).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNDEFINED_KEY',
    });
  });

  it('returns XPATH_ARITY for wrong argument counts when keys are enabled', () => {
    const keys: readonly XPathKeyDefinition[] = [{ name: 'byId', match: 'book', use: '@id' }];
    for (const expr of ['key()', 'key("byId")', 'key("byId", "b1", "extra")']) {
      expect(evaluateXPath(DOC, expr, { keys })).toMatchObject({
        ok: false,
        reason: 'error',
        code: 'XPATH_ARITY',
      });
    }
  });
});

describe('XPath 1.0 key() & key index: lazy caching and shared KeyIndex API', () => {
  const tree = buildXmlTree(DOC, 1000);
  const ns = new Map<string, string>([
    ['xml', 'http://www.w3.org/XML/1998/namespace'],
    ['b', 'urn:books'],
  ]);

  it('builds each key lazily only on first lookup and never builds unused keys', () => {
    const index = createKeyIndex(
      tree.document,
      ns,
      [
        { name: 'byId', match: 'book', use: '@id' },
        { name: 'unused', match: 'article', use: '@id' },
      ],
      LIMITS,
    );

    expect(getKeyIndexBuildCount(index, 'byId')).toBe(0);
    expect(getKeyIndexBuildCount(index, 'unused')).toBe(0);

    const first = evaluateParsed(
      'key("byId", "b1")',
      tree.document,
      tree.document,
      ns,
      LIMITS,
      undefined,
      index,
    );
    expect(isNodeSet(first) && first.length).toBe(1);
    expect(getKeyIndexBuildCount(index, 'byId')).toBe(1);
    expect(getKeyIndexBuildCount(index, 'unused')).toBe(0);
  });

  it('reuses built buckets across multiple evaluateParsed calls without rebuilding', () => {
    const index = createKeyIndex(
      tree.document,
      ns,
      [{ name: 'byId', match: 'book', use: '@id' }],
      LIMITS,
    );

    const r1 = evaluateParsedWithStats(
      'key("byId", "b1")',
      tree.document,
      tree.document,
      ns,
      LIMITS,
      undefined,
      index,
    );
    expect(isNodeSet(r1.value) && r1.value.length).toBe(1);
    expect(getKeyIndexBuildCount(index, 'byId')).toBe(1);

    // Subsequent calls can run with a tiny maxOps budget because the index is already cached.
    for (const id of ['b1', 'b2', 'b3', 'missing']) {
      const vars = new Map<string, XValue>([['target', id]]);
      const r = evaluateParsedWithStats(
        'count(key("byId", $target))',
        tree.document,
        tree.document,
        ns,
        { maxOps: 15 },
        vars,
        index,
      );
      expect(r.value).toBe(id === 'missing' ? 0 : 1);
      expect(r.ops).toBeLessThan(15);
    }
    expect(getKeyIndexBuildCount(index, 'byId')).toBe(1);
  });

  it('caches empty match sets without rebuilding on repeated lookups', () => {
    const index = createKeyIndex(
      tree.document,
      ns,
      [{ name: 'never', match: 'nonexistent', use: '@id' }],
      LIMITS,
    );
    expect(
      evaluateParsed(
        'count(key("never", "x"))',
        tree.document,
        tree.document,
        ns,
        LIMITS,
        undefined,
        index,
      ),
    ).toBe(0);
    expect(
      evaluateParsed(
        'count(key("never", "y"))',
        tree.document,
        tree.document,
        ns,
        LIMITS,
        undefined,
        index,
      ),
    ).toBe(0);
    expect(getKeyIndexBuildCount(index, 'never')).toBe(1);
  });

  it('combines evaluateXPath variables and keys options cleanly', () => {
    const res = evaluateXPath(DOC, 'key("byId", $target)/title', {
      variables: { target: 'b2' },
      keys: [{ name: 'byId', match: 'book', use: '@id' }],
    });
    expect(nodePaths(res)).toEqual(['/lib[1]/shelf[1]/book[2]/title[1]']);
  });

  it('throws XPATH_TYPE if a KeyIndex from another document tree is passed', () => {
    const otherTree = buildXmlTree('<other/>', 100);
    const index = createKeyIndex(
      tree.document,
      ns,
      [{ name: 'byId', match: 'book', use: '@id' }],
      LIMITS,
    );
    expectXPathError(
      () =>
        evaluateParsed(
          'key("byId", "b1")',
          otherTree.document,
          otherTree.document,
          ns,
          LIMITS,
          undefined,
          index,
        ),
      'XPATH_TYPE',
    );
  });
});

describe('XPath 1.0 key() & key index: limits, CJK, and prototype safety', () => {
  it('enforces maxOps and deadline limits during key index construction without caching partial builds', () => {
    const tree = buildXmlTree(`<r>${'<s id="x"/>'.repeat(50)}</r>`, 1000);
    const ns = new Map<string, string>();
    const index = createKeyIndex(tree.document, ns, [{ name: 'k', match: 's', use: '@id' }]);

    expectXPathError(
      () =>
        evaluateParsed(
          'key("k", "x")',
          tree.document,
          tree.document,
          ns,
          { maxOps: 15 },
          undefined,
          index,
        ),
      'XPATH_LIMIT',
    );
    expect(getKeyIndexBuildCount(index, 'k')).toBe(0);

    expectXPathError(
      () =>
        evaluateParsed(
          'key("k", "x")',
          tree.document,
          tree.document,
          ns,
          { maxOps: 100_000, deadline: Date.now() - 10 },
          undefined,
          index,
        ),
      'XPATH_LIMIT',
    );
    expect(getKeyIndexBuildCount(index, 'k')).toBe(0);

    // Succeeds once generous limits are given.
    const res = evaluateParsed(
      'count(key("k", "x"))',
      tree.document,
      tree.document,
      ns,
      LIMITS,
      undefined,
      index,
    );
    expect(res).toBe(50);
    expect(getKeyIndexBuildCount(index, 'k')).toBe(1);
  });

  it('enforces maxNodes cap during key index construction with XPATH_LIMIT', () => {
    const xml = `<r>${Array.from({ length: 10 }, (_, i) => `<a>v${i}</a>`).join('')}</r>`;
    // Cross-product `use="//a"` produces 10 distinct key values x 10 matched nodes = 100 entries > 25.
    expect(
      evaluateXPath(xml, 'count(key("cross", "v1"))', {
        keys: [{ name: 'cross', match: 'a', use: '//a' }],
        maxNodes: 25,
      }),
    ).toMatchObject({ ok: false, reason: 'error', code: 'XPATH_LIMIT' });

    // Matched-node count alone exceeding KeyIndexLimits.maxNodes also aborts with XPATH_LIMIT.
    const tree = buildXmlTree(xml, 100);
    const ns = new Map<string, string>();
    const idx = createKeyIndex(tree.document, ns, [{ name: 'a', match: 'a', use: '.' }], {
      maxOps: 100_000,
      maxNodes: 5,
    });
    expectXPathError(
      () =>
        evaluateParsed('key("a", "v1")', tree.document, tree.document, ns, LIMITS, undefined, idx),
      'XPATH_LIMIT',
    );
  });

  it('handles prototype-named key names and key values safely', () => {
    const xml =
      '<r><item k="__proto__" id="1"/><item k="constructor" id="2"/><item k="toString" id="3"/><item k="hasOwnProperty" id="4"/></r>';
    const keys: readonly XPathKeyDefinition[] = [
      { name: '__proto__', match: 'item', use: '@k' },
      { name: 'constructor', match: 'item', use: '@k' },
      { name: 'toString', match: 'item', use: '@k' },
      { name: 'hasOwnProperty', match: 'item', use: '@k' },
    ];
    expect(nodePaths(evaluateXPath(xml, 'key("__proto__", "__proto__")', { keys }))).toEqual([
      '/r[1]/item[1]',
    ]);
    expect(nodePaths(evaluateXPath(xml, 'key("constructor", "constructor")', { keys }))).toEqual([
      '/r[1]/item[2]',
    ]);
    expect(nodePaths(evaluateXPath(xml, 'key("toString", "toString")', { keys }))).toEqual([
      '/r[1]/item[3]',
    ]);
    expect(
      nodePaths(evaluateXPath(xml, 'key("hasOwnProperty", "hasOwnProperty")', { keys })),
    ).toEqual(['/r[1]/item[4]']);
    expect(nodePaths(evaluateXPath(xml, 'key("toString", "valueOf")', { keys }))).toEqual([]);
  });

  it('handles CJK key names, XML element names, and key values', () => {
    const cjkXml =
      '<目録><書籍 コード="技術-01">型システム</書籍><書籍 コード="歴史-02">日本史</書籍></目録>';
    const keys: readonly XPathKeyDefinition[] = [
      { name: '書籍キー', match: '書籍', use: '@コード' },
    ];
    expect(nodePaths(evaluateXPath(cjkXml, 'key("書籍キー", "技術-01")', { keys }))).toEqual([
      '/目録[1]/書籍[1]',
    ]);
  });
});

describe('XPath 1.0 key() & key index: 5,000-element performance regression', () => {
  it('evaluates uniqueness checks via key() in linear ops compared to quadratic scan', () => {
    const count = 5000;
    const parts: string[] = ['<root>'];
    for (let i = 1; i <= count; i += 1) {
      parts.push(`<s id="n${i}"/>`);
    }
    // Seed one duplicate ID (`n42`) so uniqueness failure detection is also verified.
    parts.push('<s id="n42"/>');
    parts.push('</root>');
    const xml = parts.join('');

    const tree = buildXmlTree(xml, 100_000);
    const ns = new Map<string, string>();
    const bigLimits = { maxOps: 5_000_000 };

    // Single-query uniqueness check across all 5,001 elements using lazy key index:
    // `//s[count(key('by-id', @id)) > 1]` must find both `<s id="n42"/>` elements.
    const keyedAll = evaluateParsedWithStats(
      '//s[count(key("by-id", @id)) > 1]',
      tree.document,
      tree.document,
      ns,
      bigLimits,
      undefined,
      [{ name: 'by-id', match: 's', use: '@id' }],
    );
    expect(isNodeSet(keyedAll.value)).toBe(true);
    const dupNodes = keyedAll.value as readonly XNode[];
    expect(dupNodes).toHaveLength(2);
    expect(dupNodes.every((n) => n.attributes[0]?.value === 'n42')).toBe(true);

    // Shared KeyIndex over 50 probes vs naive `count(//s[@id = $id]) = 1` over 50 probes.
    const sharedIndex = createKeyIndex(
      tree.document,
      ns,
      [{ name: 'by-id', match: 's', use: '@id' }],
      bigLimits,
    );
    let keyedProbeOps = 0;
    let naiveProbeOps = 0;
    for (let i = 1; i <= 50; i += 1) {
      const vars = new Map<string, XValue>([['id', `n${i * 90}`]]);
      const kr = evaluateParsedWithStats(
        'count(key("by-id", $id)) = 1',
        tree.document,
        tree.document,
        ns,
        bigLimits,
        vars,
        sharedIndex,
      );
      expect(kr.value).toBe(true);
      keyedProbeOps += kr.ops;

      const nr = evaluateParsedWithStats(
        'count(//s[@id = $id]) = 1',
        tree.document,
        tree.document,
        ns,
        bigLimits,
        vars,
      );
      expect(nr.value).toBe(true);
      naiveProbeOps += nr.ops;
    }

    // Deterministic ops bounds:
    // 1. All 5,001 elements checked in one query (`keyedAll.ops`) must stay linear (< 100k ops).
    expect(keyedAll.ops).toBeLessThan(100_000);
    // 2. Even including the 5,001-node initial build, 50 keyed probes use <= 1/20th of 50 naive probes.
    expect(keyedProbeOps * 20).toBeLessThan(naiveProbeOps);
  });
});
