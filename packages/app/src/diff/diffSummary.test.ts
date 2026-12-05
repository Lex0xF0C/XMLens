import { describe, expect, it } from 'vitest';
import type { XmlDifference } from '@xmlens/core';
import { excerpt, jumpRange, mapDiffCallResult, valueChangeParts } from './diffSummary';

const base: XmlDifference = {
  kind: 'changed',
  nodeType: 'text',
  path: '/a[1]/text()[1]',
  name: '',
  anchorOffset: 5,
};

describe('diffSummary', () => {
  it('flattens whitespace and cuts long values by code point', () => {
    expect(excerpt('a \n  b')).toBe('a b');
    expect(excerpt('日本語テキスト', 3)).toBe('日本語…');
    expect(excerpt('x'.repeat(100)).endsWith('…')).toBe(true);
  });

  it('reports value changes only when a value exists', () => {
    expect(valueChangeParts(base)).toBeNull();
    expect(valueChangeParts({ ...base, leftValue: 'a', rightValue: 'b' })).toEqual({
      left: 'a',
      right: 'b',
    });
    expect(valueChangeParts({ ...base, rightValue: 'b' })).toEqual({ left: null, right: 'b' });
  });

  it('jumps to the left span, or to the anchor for added nodes', () => {
    expect(jumpRange({ ...base, left: { offset: 3, endOffset: 9 } })).toEqual({ from: 3, to: 9 });
    expect(jumpRange({ ...base, kind: 'added' })).toEqual({ from: 5, to: 5 });
  });

  it('maps worker call results', () => {
    expect(mapDiffCallResult({ status: 'cancelled' })).toBeNull();
    expect(mapDiffCallResult({ status: 'timeout' })).toEqual({ status: 'timeout' });
    expect(mapDiffCallResult({ status: 'error', message: 'x' })).toEqual({
      status: 'error',
      message: 'x',
    });
    expect(
      mapDiffCallResult({
        status: 'ok',
        result: { ok: false, reason: 'not-well-formed', side: 'right', diagnostics: [] },
      }),
    ).toEqual({ status: 'not-well-formed', side: 'right' });
    expect(
      mapDiffCallResult({
        status: 'ok',
        result: { ok: true, equal: true, differences: [], truncated: false },
      })?.status,
    ).toBe('diff');
  });
});
