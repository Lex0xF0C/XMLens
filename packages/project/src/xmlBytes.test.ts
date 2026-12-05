import { describe, expect, it } from 'vitest';
import { utf8 } from './testBytes';
import { decodeDocumentBytes } from './xmlBytes';

const enc = utf8;

describe('decodeDocumentBytes', () => {
  it('decodes UTF-8 with and without BOM, including CJK and astral characters', () => {
    const text = '<a>日本語😀</a>';
    const plain = decodeDocumentBytes(enc(text));
    expect(plain).toEqual({ ok: true, text, encoding: 'UTF-8' });
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(text)]);
    expect(decodeDocumentBytes(bom)).toMatchObject({ ok: true, text });
  });

  it('rejects malformed UTF-8', () => {
    for (const bytes of [
      [0xc0, 0x80],
      [0xe3, 0x81],
      [0xff],
      [0xed, 0xa0, 0x80],
      [0xf4, 0x90, 0x80, 0x80],
    ]) {
      const r = decodeDocumentBytes(new Uint8Array([0x3c, 0x61, 0x3e, ...bytes]));
      expect(r.ok).toBe(false);
    }
  });

  it('decodes UTF-16LE and UTF-16BE with BOM and rejects lone surrogates', () => {
    const le = new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x61, 0x00, 0x2f, 0x00, 0x3e, 0x00]);
    expect(decodeDocumentBytes(le)).toMatchObject({ ok: true, text: '<a/>' });
    const be = new Uint8Array([0xfe, 0xff, 0x00, 0x3c, 0x00, 0x61, 0x00, 0x2f, 0x00, 0x3e]);
    expect(decodeDocumentBytes(be)).toMatchObject({ ok: true, text: '<a/>' });
    const lone = new Uint8Array([0xff, 0xfe, 0x00, 0xd8]);
    expect(decodeDocumentBytes(lone).ok).toBe(false);
  });

  it('delegates other encodings to the host decoder, or reports them unsupported', () => {
    const sjis = enc('<?xml version="1.0" encoding="Shift_JIS"?><a/>');
    expect(decodeDocumentBytes(sjis).ok).toBe(false);
    const delegated = decodeDocumentBytes(sjis, (_b, label) => `decoded:${label}`);
    expect(delegated).toMatchObject({ ok: true, text: 'decoded:Shift_JIS' });
    expect(decodeDocumentBytes(sjis, () => undefined).ok).toBe(false);
  });

  it('reports UTF-32 as unsupported', () => {
    const r = decodeDocumentBytes(new Uint8Array([0x00, 0x00, 0xfe, 0xff, 0, 0, 0, 0x3c]));
    expect(r.ok).toBe(false);
  });
});
