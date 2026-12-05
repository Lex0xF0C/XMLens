import { describe, expect, it } from 'vitest';
import type { XmlDifference } from '@xmlens/core';
import {
  buildLineView,
  excerpt,
  jumpRange,
  mapDiffCallResult,
  valueChangeParts,
} from './diffSummary';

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

  it('marks the lines touched by difference spans on each side', () => {
    const text = 'a\nbbb\nc\r\nd';
    const diff: XmlDifference = {
      ...base,
      kind: 'removed',
      left: { offset: 3, endOffset: 5 },
      anchorOffset: 3,
    };
    const added: XmlDifference = { ...base, kind: 'added', right: { offset: 0, endOffset: 1 } };
    const left = buildLineView(text, [diff, added], 'left');
    expect(left.rows.map((r) => [r.number, r.text, r.mark])).toEqual([
      [1, 'a', null],
      [2, 'bbb', 'removed'],
      [3, 'c', null],
      [4, 'd', null],
    ]);
    const right = buildLineView(text, [diff, added], 'right');
    expect(right.rows[0]?.mark).toBe('added');
    expect(buildLineView(text, [], 'left', 2)).toMatchObject({ truncated: true });
  });

  it('escalates a line touched by different kinds to changed', () => {
    const both: XmlDifference[] = [
      { ...base, kind: 'removed', left: { offset: 0, endOffset: 1 }, anchorOffset: 0 },
      { ...base, kind: 'changed', left: { offset: 1, endOffset: 2 }, anchorOffset: 1 },
    ];
    expect(buildLineView('ab', both, 'left').rows[0]?.mark).toBe('changed');
  });
});
