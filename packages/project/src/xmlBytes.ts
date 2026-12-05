import { detectXmlEncoding, type Diagnostic } from '@xmlens/core';

/**
 * Semantic diagnostic message keys emitted when decoding document bytes for reference
 * extraction. Locale entries in `locales/*.json` are added when UI surfaces render them.
 */
export const XML_BYTES_DIAGNOSTIC_KEYS = {
  UNSUPPORTED_ENCODING: 'diagnostics.xmlBytes.unsupportedEncoding',
  DECODE_ERROR: 'diagnostics.xmlBytes.decodeError',
} as const;

/**
 * Optional host-supplied decoder for encodings other than UTF-8 / UTF-16 (for example a
 * `TextDecoder` wrapper in the app package). `packages/project` is DOM-free and cannot
 * reference `TextDecoder` itself. Returns `undefined` when the label is not supported or the
 * bytes are malformed.
 */
export type DecodeTextFn = (bytes: Uint8Array, encodingLabel: string) => string | undefined;

export type DecodeDocumentBytesResult =
  | { readonly ok: true; readonly text: string; readonly encoding: string }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

function decodeUtf8Strict(bytes: Uint8Array, start: number): string | undefined {
  const parts: string[] = [];
  let chunk: number[] = [];
  const flush = (): void => {
    if (chunk.length > 0) {
      parts.push(String.fromCodePoint(...chunk));
      chunk = [];
    }
  };
  let i = start;
  while (i < bytes.length) {
    const b0 = bytes[i] as number;
    let cp: number;
    let extra: number;
    let min: number;
    if (b0 < 0x80) {
      cp = b0;
      extra = 0;
      min = 0;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      cp = b0 & 0x1f;
      extra = 1;
      min = 0x80;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      cp = b0 & 0x0f;
      extra = 2;
      min = 0x800;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      cp = b0 & 0x07;
      extra = 3;
      min = 0x10000;
    } else {
      return undefined;
    }
    for (let k = 1; k <= extra; k += 1) {
      const bk = bytes[i + k];
      if (bk === undefined || (bk & 0xc0) !== 0x80) {
        return undefined;
      }
      cp = (cp << 6) | (bk & 0x3f);
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return undefined;
    }
    chunk.push(cp);
    if (chunk.length >= 4096) {
      flush();
    }
    i += extra + 1;
  }
  flush();
  return parts.join('');
}

function decodeUtf16(bytes: Uint8Array, start: number, littleEndian: boolean): string | undefined {
  if ((bytes.length - start) % 2 !== 0) {
    return undefined;
  }
  const parts: string[] = [];
  let units: number[] = [];
  for (let i = start; i < bytes.length; i += 2) {
    const a = bytes[i] as number;
    const b = bytes[i + 1] as number;
    units.push(littleEndian ? a | (b << 8) : (a << 8) | b);
    if (units.length >= 4096) {
      parts.push(String.fromCharCode(...units));
      units = [];
    }
  }
  parts.push(String.fromCharCode(...units));
  const text = parts.join('');
  // Reject lone surrogates so malformed input is reported rather than silently altered.
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return undefined;
      }
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return undefined;
    }
  }
  return text;
}

/**
 * Decodes an XML document's bytes (BOM / XML declaration aware per XML 1.0 Appendix F) into
 * text without throwing. UTF-8 and UTF-16 are decoded in pure ES2022; other encodings are
 * delegated to the optional host `decodeText`.
 */
export function decodeDocumentBytes(
  bytes: Uint8Array,
  decodeText?: DecodeTextFn,
): DecodeDocumentBytesResult {
  const detection = detectXmlEncoding(bytes);
  if (!detection.supported) {
    return {
      ok: false,
      diagnostics: [
        ...detection.diagnostics,
        {
          severity: 'warning',
          code: 'XMLBYTES_UNSUPPORTED_ENCODING',
          messageKey: XML_BYTES_DIAGNOSTIC_KEYS.UNSUPPORTED_ENCODING,
          params: { encoding: detection.encoding },
          source: 'core',
        },
      ],
    };
  }

  let text: string | undefined;
  if (detection.encoding === 'UTF-8') {
    text = decodeUtf8Strict(bytes, detection.bomLength);
  } else if (detection.encoding === 'UTF-16LE') {
    text = decodeUtf16(bytes, detection.bomLength, true);
  } else if (detection.encoding === 'UTF-16BE') {
    text = decodeUtf16(bytes, detection.bomLength, false);
  } else if (decodeText) {
    text = decodeText(bytes, detection.encoding);
  } else {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'warning',
          code: 'XMLBYTES_UNSUPPORTED_ENCODING',
          messageKey: XML_BYTES_DIAGNOSTIC_KEYS.UNSUPPORTED_ENCODING,
          params: { encoding: detection.encoding },
          source: 'core',
        },
      ],
    };
  }

  if (text === undefined) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'warning',
          code: 'XMLBYTES_DECODE_ERROR',
          messageKey: XML_BYTES_DIAGNOSTIC_KEYS.DECODE_ERROR,
          params: { encoding: detection.encoding },
          source: 'core',
        },
      ],
    };
  }
  return { ok: true, text, encoding: detection.encoding };
}
