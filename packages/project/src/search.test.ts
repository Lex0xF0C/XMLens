import { describe, expect, it } from 'vitest';
import { replaceText, searchText, type TextSearchOptions } from './index';

const CS: TextSearchOptions = { caseSensitive: true, wholeWord: false };
const CI: TextSearchOptions = { caseSensitive: false, wholeWord: false };
const WW: TextSearchOptions = { caseSensitive: true, wholeWord: true };

describe('searchText', () => {
  it('reports line, column, and preview across LF, CRLF, and CR line breaks', () => {
    const text = '<a>\n  <b id="x"/>\r\n  <b id="y"/>\r<b/>';
    const hits = searchText(text, '<b', CS);
    expect(hits.map((h) => [h.line, h.column])).toEqual([
      [2, 3],
      [3, 3],
      [4, 1],
    ]);
    expect(hits[0]?.lineText).toBe('  <b id="x"/>');
  });

  it('supports case folding, whole words, CJK, and overlapping candidates', () => {
    expect(searchText('Foo foo FOO', 'foo', CI)).toHaveLength(3);
    expect(searchText('Foo foo FOO', 'foo', CS)).toHaveLength(1);
    expect(searchText('id idx _id id', 'id', WW).map((h) => h.offset)).toEqual([0, 11]);
    expect(searchText('条文 第一条 条文', '条文', CS)).toHaveLength(2);
    expect(searchText('aaaa', 'aa', CS)).toHaveLength(2);
    expect(searchText('abc', '', CS)).toEqual([]);
  });

  it('caps the number of matches', () => {
    expect(searchText('a'.repeat(100), 'a', CS, 10)).toHaveLength(10);
  });
});

describe('replaceText', () => {
  it('replaces literally, including characters that are special in regular expressions', () => {
    expect(replaceText('a.b a.b', 'a.b', '$1(x)', CS)).toEqual({ text: '$1(x) $1(x)', count: 2 });
    expect(replaceText('Foo foo', 'foo', 'x', CI)).toEqual({ text: 'x x', count: 2 });
    expect(replaceText('none', 'zzz', 'x', CS)).toEqual({ text: 'none', count: 0 });
    expect(replaceText('id idx', 'id', 'key', WW)).toEqual({ text: 'key idx', count: 1 });
  });
});
