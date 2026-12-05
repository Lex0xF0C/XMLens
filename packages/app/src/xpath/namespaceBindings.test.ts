import { describe, expect, it } from 'vitest';
import { parseNamespaceBindings } from './namespaceBindings';

describe('parseNamespaceBindings', () => {
  it('parses prefix=uri lines and ignores blanks', () => {
    expect(parseNamespaceBindings('a=urn:a\n\n  b = http://x/y?z=1 \r\n')).toEqual({
      ok: true,
      bindings: { a: 'urn:a', b: 'http://x/y?z=1' },
    });
    expect(parseNamespaceBindings('')).toEqual({ ok: true, bindings: {} });
  });

  it('reports the first malformed line', () => {
    expect(parseNamespaceBindings('a=urn:a\nnoequals')).toEqual({ ok: false, line: 2 });
    expect(parseNamespaceBindings('=urn:a')).toEqual({ ok: false, line: 1 });
    expect(parseNamespaceBindings('1a=urn:a')).toEqual({ ok: false, line: 1 });
    expect(parseNamespaceBindings('a=')).toEqual({ ok: false, line: 1 });
    expect(parseNamespaceBindings('a:b=urn:a')).toEqual({ ok: false, line: 1 });
  });
});
