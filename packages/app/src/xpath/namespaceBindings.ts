export type NamespaceBindingsParse =
  | { readonly ok: true; readonly bindings: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly line: number };

const NCNAME = /^[A-Za-z_\u00C0-\uFFFD][\w.\-\u00B7\u00C0-\uFFFD]*$/u;

/**
 * Parses "prefix=uri" lines (blank lines ignored) into an XPath prefix map.
 * Returns the 1-based number of the first malformed line instead of throwing.
 */
export function parseNamespaceBindings(text: string): NamespaceBindingsParse {
  const bindings: Record<string, string> = {};
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (line === '') {
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) {
      return { ok: false, line: i + 1 };
    }
    const prefix = line.slice(0, eq).trim();
    const uri = line.slice(eq + 1).trim();
    if (!NCNAME.test(prefix) || prefix.includes(':') || uri === '') {
      return { ok: false, line: i + 1 };
    }
    bindings[prefix] = uri;
  }
  return { ok: true, bindings };
}
