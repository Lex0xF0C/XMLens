import { describe, expect, it } from 'vitest';
import { decodeProjectText, encodeProjectText } from './projectText';

const enc = (s: string) => new TextEncoder().encode(s);

describe('decodeProjectText / encodeProjectText', () => {
  it('round-trips UTF-8 with and without a BOM', () => {
    const plain = decodeProjectText(enc('<a>日本語</a>'), 1000);
    expect(plain).toEqual({ ok: true, text: '<a>日本語</a>', bom: false });
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc('<a/>')]);
    const decoded = decodeProjectText(withBom, 1000);
    expect(decoded).toEqual({ ok: true, text: '<a/>', bom: true });
    if (decoded.ok) {
      expect([...encodeProjectText(decoded.text, decoded.bom)]).toEqual([...withBom]);
    }
  });

  it('skips files it cannot rewrite safely', () => {
    expect(decodeProjectText(new Uint8Array([0xff, 0xfe, 0x3c, 0]), 1000)).toEqual({
      ok: false,
      reason: 'encoding',
    });
    expect(decodeProjectText(new Uint8Array([1, 0, 2]), 1000)).toEqual({
      ok: false,
      reason: 'binary',
    });
    expect(decodeProjectText(new Uint8Array([0x80, 0x81]), 1000)).toEqual({
      ok: false,
      reason: 'encoding',
    });
    expect(decodeProjectText(enc('<?xml version="1.0" encoding="ISO-8859-1"?><a/>'), 1000)).toEqual(
      { ok: false, reason: 'encoding' },
    );
    expect(decodeProjectText(enc('<?xml version="1.0" encoding="UTF-8"?><a/>'), 1000).ok).toBe(
      true,
    );
    expect(decodeProjectText(enc('0123456789'), 5)).toEqual({ ok: false, reason: 'too-large' });
  });
});
