/** UTF-8 decode/encode of Project files for text search and replace (DOM APIs, so it lives in the app). */
export type ProjectFileDecode =
  | { readonly ok: true; readonly text: string; readonly bom: boolean }
  | { readonly ok: false; readonly reason: 'binary' | 'encoding' | 'too-large' };

/**
 * Decodes Project bytes for searching. Only UTF-8 is accepted (so a replace can write the file back
 * without changing its encoding): UTF-16 BOMs, invalid UTF-8, NUL bytes, and XML declarations that
 * name another encoding are skipped rather than guessed.
 */
export function decodeProjectText(bytes: Uint8Array, maxBytes: number): ProjectFileDecode {
  if (bytes.byteLength > maxBytes) {
    return { ok: false, reason: 'too-large' };
  }
  if (
    bytes.byteLength >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
  ) {
    return { ok: false, reason: 'encoding' };
  }
  if (bytes.includes(0)) {
    return { ok: false, reason: 'binary' };
  }
  const bom = bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bom ? bytes.subarray(3) : bytes,
    );
  } catch {
    return { ok: false, reason: 'encoding' };
  }
  const declared = /^\s*<\?xml[^>]*\sencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(text);
  const name = declared?.[1]?.toLowerCase();
  if (name !== undefined && name !== 'utf-8' && name !== 'utf8' && name !== 'us-ascii') {
    return { ok: false, reason: 'encoding' };
  }
  return { ok: true, text, bom };
}

/** Encodes text back to UTF-8, restoring a BOM that `decodeProjectText` saw. */
export function encodeProjectText(text: string, bom: boolean): Uint8Array {
  const body = new TextEncoder().encode(text);
  if (!bom) {
    return body;
  }
  const out = new Uint8Array(body.byteLength + 3);
  out.set([0xef, 0xbb, 0xbf], 0);
  out.set(body, 3);
  return out;
}
