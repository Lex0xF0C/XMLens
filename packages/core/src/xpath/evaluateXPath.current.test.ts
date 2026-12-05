import { describe, expect, it } from 'vitest';
import { evaluateXPath } from '../index';
import type { XPathKeyDefinition } from './keyIndex';
import { buildXmlTree, type XNode } from './xmlTree';
import {
  createKeyIndex,
  evaluateParsed,
  evaluateParsedWithStats,
  isNodeSet,
  type XValue,
} from './xpath1Eval';
import { XPathError } from './xpath1Parser';

const DOC = `<?xml version="1.0" encoding="UTF-8"?>
<d:doc xmlns:d="urn:xmlens:test:doc">
  <d:section eId="s1" cat="law">
    <d:heading>第一章</d:heading>
    <d:ref href="#s2" targetCat="law"/>
  </d:section>
  <d:section eId="s2" cat="law">
    <d:heading>第二章</d:heading>
    <d:ref href="#s1" targetCat="note"/>
  </d:section>
  <d:note eId="s3" cat="note">本文</d:note>
</d:doc>`;

const NS = new Map<string, string>([
  ['xml', 'http://www.w3.org/XML/1998/namespace'],
  ['d', 'urn:xmlens:test:doc'],
]);

const LIMITS = { maxOps: 100_000 };

function expectXPathErrorCode(fn: () => unknown, code: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(XPathError);
  if (caught instanceof XPathError) {
    expect(caught.code).toBe(code);
  }
}

describe('XPath 1.0 current() support', () => {
  const tree = buildXmlTree(DOC, 1000);
  const docEl = tree.document.children.find((c) => c.kind === 'element') as XNode;
  const sections = docEl.children.filter((c) => c.kind === 'element' && c.localName === 'section');
  const sec1 = sections[0] as XNode;
  const sec2 = sections[1] as XNode;
  const refInSec1 = sec1.children.find(
    (c) => c.kind === 'element' && c.localName === 'ref',
  ) as XNode;

  it('keeps current() throwing XPATH_UNKNOWN_FUNCTION when currentNode is omitted', () => {
    expectXPathErrorCode(
      () => evaluateParsed('current()', tree.document, sec1, NS, LIMITS),
      'XPATH_UNKNOWN_FUNCTION',
    );
    expect(
      evaluateXPath(DOC, '//d:section[@eId = current()/@eId]', {
        namespaces: { d: 'urn:xmlens:test:doc' },
      }),
    ).toMatchObject({
      ok: false,
      reason: 'error',
      code: 'XPATH_UNKNOWN_FUNCTION',
    });
  });

  it('throws XPATH_ARITY when current() is called with arguments and currentNode is provided', () => {
    expectXPathErrorCode(
      () =>
        evaluateParsed('current(.)', tree.document, sec1, NS, LIMITS, undefined, undefined, sec1),
      'XPATH_ARITY',
    );
  });

  it('returns the outer currentNode as a 1-node node-set regardless of predicate context shifts', () => {
    const selfVal = evaluateParsed(
      'current()',
      tree.document,
      sec1,
      NS,
      LIMITS,
      undefined,
      undefined,
      sec1,
    );
    expect(isNodeSet(selfVal) && selfVal).toEqual([sec1]);

    // Inside //d:section[...], '.' shifts to each section while current() remains sec1 even when contextNode is refInSec1
    const matchedFromInnerContext = evaluateParsed(
      '//d:section[@eId = current()/@eId]',
      tree.document,
      refInSec1,
      NS,
      LIMITS,
      undefined,
      undefined,
      sec1,
    );
    expect(isNodeSet(matchedFromInnerContext) && matchedFromInnerContext).toEqual([sec1]);

    // Nested predicates + parent axis navigation off current()
    const targetSection = evaluateParsed(
      '//d:section[@eId = substring(current()/@href, 2) and @cat = current()/../@cat]',
      tree.document,
      refInSec1,
      NS,
      LIMITS,
      undefined,
      undefined,
      refInSec1,
    );
    expect(isNodeSet(targetSection) && targetSection).toEqual([sec2]);
  });

  it('combines current(), key(), and variables in evaluateParsedWithStats', () => {
    const keys: readonly XPathKeyDefinition[] = [{ name: 'byId', match: 'd:*[@eId]', use: '@eId' }];
    const index = createKeyIndex(tree.document, NS, keys, LIMITS);
    const vars = new Map<string, XValue>([['wantCat', 'law']]);

    const res = evaluateParsedWithStats(
      'key("byId", substring(current()/@href, 2))[@cat = $wantCat]',
      tree.document,
      refInSec1,
      NS,
      LIMITS,
      vars,
      index,
      refInSec1,
    );
    expect(isNodeSet(res.value) && res.value).toEqual([sec2]);
    expect(res.ops).toBeGreaterThan(0);
  });

  it('disallows current() during lazy key() index construction', () => {
    const keys: readonly XPathKeyDefinition[] = [
      { name: 'badUse', match: 'd:section', use: 'current()/@eId' },
    ];
    expectXPathErrorCode(
      () =>
        evaluateParsed(
          'key("badUse", "s1")',
          tree.document,
          sec1,
          NS,
          LIMITS,
          undefined,
          keys,
          sec1,
        ),
      'XPATH_UNKNOWN_FUNCTION',
    );
  });
});
