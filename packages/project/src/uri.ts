/**
 * Pure TypeScript, DOM-free RFC 3986 URI reference parser, resolver, and normalizer.
 *
 * Implements:
 * - RFC 3986 §3 / Appendix B component parsing (`parseUri`)
 * - RFC 3986 §5.2.2 Transform References (`resolveReference`, strict mode by default)
 * - RFC 3986 §5.2.3 Merge Paths (`mergePaths`)
 * - RFC 3986 §5.2.4 Remove Dot Segments (`removeDotSegments`)
 * - RFC 3986 §5.3 Component Recomposition (`recomposeUri`)
 * - RFC 3986 §6.2.2 syntax-based normalization + empty-port removal (`normalizeUri`)
 *
 * Out of scope:
 * - RFC 3986 §6.2.3 scheme-based normalization (e.g., default port stripping or empty path → `/`)
 * - RFC 3987 IRI-to-URI percent-encoding or character-validity rejection
 */

/**
 * Five URI reference components per RFC 3986 §3 and Appendix B.
 * Preserves the distinction between an undefined component (delimiter absent)
 * and an empty-string component (delimiter present with zero content).
 */
export interface ParsedUri {
  readonly scheme: string | undefined;
  readonly authority: string | undefined;
  readonly path: string;
  readonly query: string | undefined;
  readonly fragment: string | undefined;
}

export interface ResolveReferenceOptions {
  readonly strict?: boolean;
}

/**
 * RFC 3986 Appendix B regular expression for breaking down a URI reference.
 * Capture groups:
 *   $2 = scheme, $4 = authority, $5 = path, $7 = query, $9 = fragment.
 */
const RFC3986_APPENDIX_B_RE = /^(([^:/?#]+):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#([\s\S]*))?/;

const UPPER_HEX = '0123456789ABCDEF';

function parseHexNibble(code: number): number {
  if (code >= 0x30 && code <= 0x39) {
    return code - 0x30;
  }
  if (code >= 0x41 && code <= 0x46) {
    return code - 0x41 + 10;
  }
  if (code >= 0x61 && code <= 0x66) {
    return code - 0x61 + 10;
  }
  return -1;
}

function isRfc3986UnreservedByte(byte: number): boolean {
  return (
    (byte >= 0x41 && byte <= 0x5a) || // A-Z
    (byte >= 0x61 && byte <= 0x7a) || // a-z
    (byte >= 0x30 && byte <= 0x39) || // 0-9
    byte === 0x2d || // -
    byte === 0x2e || // .
    byte === 0x5f || // _
    byte === 0x7e // ~
  );
}

/**
 * Normalizes percent-encoded triplets in a single URI component:
 * - Decodes `%XX` for RFC 3986 §2.3 unreserved ASCII characters (`A-Za-z0-9-._~`).
 * - Uppercases hex digits of all remaining valid `%XX` triplets (§6.2.2.1).
 * - Leaves non-ASCII characters and malformed `%` sequences untouched.
 */
function normalizePercentEncoding(value: string, lowercaseDecodedAscii = false): string {
  let out = '';
  let i = 0;

  while (i < value.length) {
    const ch = value.charCodeAt(i);
    if (ch === 0x25 /* '%' */ && i + 2 < value.length) {
      const hi = parseHexNibble(value.charCodeAt(i + 1));
      const lo = parseHexNibble(value.charCodeAt(i + 2));
      if (hi >= 0 && lo >= 0) {
        const byte = (hi << 4) | lo;
        if (isRfc3986UnreservedByte(byte)) {
          const loweredByte =
            lowercaseDecodedAscii && byte >= 0x41 && byte <= 0x5a ? byte + 0x20 : byte;
          out += String.fromCharCode(loweredByte);
        } else {
          out += '%' + (UPPER_HEX[hi] ?? '') + (UPPER_HEX[lo] ?? '');
        }
        i += 3;
        continue;
      }
    }

    if (lowercaseDecodedAscii && ch >= 0x41 && ch <= 0x5a) {
      out += String.fromCharCode(ch + 0x20);
    } else {
      out += value.charAt(i);
    }
    i += 1;
  }

  return out;
}

function normalizeAuthority(authority: string): string {
  // Userinfo is case-sensitive per RFC 3986 §6.2.2.1; only percent-encoding is normalized there.
  const atIdx = authority.lastIndexOf('@');
  const userinfoPrefix =
    atIdx >= 0 ? normalizePercentEncoding(authority.slice(0, atIdx), false) + '@' : '';
  const hostPort = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;

  let rawHost: string;
  let portSuffix = '';

  if (hostPort.startsWith('[')) {
    const closeBracket = hostPort.indexOf(']');
    if (closeBracket >= 0) {
      rawHost = hostPort.slice(0, closeBracket + 1);
      const remainder = hostPort.slice(closeBracket + 1);
      if (remainder.startsWith(':')) {
        const port = remainder.slice(1);
        // Strip empty port delimiter `:` while retaining non-empty ports (§6.2.3 is out of scope).
        if (port.length > 0) {
          portSuffix = ':' + port;
        }
      } else if (remainder.length > 0) {
        portSuffix = remainder;
      }
    } else {
      rawHost = hostPort;
    }
  } else {
    const colonIdx = hostPort.lastIndexOf(':');
    if (colonIdx >= 0) {
      rawHost = hostPort.slice(0, colonIdx);
      const port = hostPort.slice(colonIdx + 1);
      if (port.length > 0) {
        portSuffix = ':' + port;
      }
    } else {
      rawHost = hostPort;
    }
  }

  return userinfoPrefix + normalizePercentEncoding(rawHost, true) + portSuffix;
}

/**
 * Parses a URI reference into its five RFC 3986 components per Appendix B.
 */
export function parseUri(ref: string): ParsedUri {
  const match = RFC3986_APPENDIX_B_RE.exec(ref);
  if (!match) {
    return {
      scheme: undefined,
      authority: undefined,
      path: '',
      query: undefined,
      fragment: undefined,
    };
  }

  return {
    scheme: match[2],
    authority: match[4],
    path: match[5] ?? '',
    query: match[7],
    fragment: match[9],
  };
}

/**
 * Removes "." and ".." complete path segments per RFC 3986 §5.2.4.
 */
export function removeDotSegments(path: string): string {
  let input = path;
  let output = '';

  while (input.length > 0) {
    // Step 2A: strip leading "../" or "./"
    if (input.startsWith('../')) {
      input = input.slice(3);
      continue;
    }
    if (input.startsWith('./')) {
      input = input.slice(2);
      continue;
    }

    // Step 2B: replace leading "/./" or complete "/." segment with "/"
    if (input.startsWith('/./')) {
      input = '/' + input.slice(3);
      continue;
    }
    if (input === '/.') {
      input = '/';
      continue;
    }

    // Step 2C: replace leading "/../" or complete "/.." segment with "/"
    // and pop the last segment (plus preceding "/") from output.
    if (input.startsWith('/../') || input === '/..') {
      input = input.startsWith('/../') ? '/' + input.slice(4) : '/';
      const lastSlash = output.lastIndexOf('/');
      output = lastSlash >= 0 ? output.slice(0, lastSlash) : '';
      continue;
    }

    // Step 2D: remove sole "." or ".."
    if (input === '.' || input === '..') {
      input = '';
      continue;
    }

    // Step 2E: move first path segment (including optional leading "/") to output
    const searchFrom = input.startsWith('/') ? 1 : 0;
    const nextSlash = input.indexOf('/', searchFrom);
    if (nextSlash === -1) {
      output += input;
      input = '';
    } else {
      output += input.slice(0, nextSlash);
      input = input.slice(nextSlash);
    }
  }

  return output;
}

/**
 * Merges a relative-path reference with a base URI's path per RFC 3986 §5.2.3.
 */
export function mergePaths(base: ParsedUri, relativePath: string): string {
  if (base.authority !== undefined && base.path === '') {
    return '/' + relativePath;
  }

  const lastSlash = base.path.lastIndexOf('/');
  if (lastSlash === -1) {
    return relativePath;
  }
  return base.path.slice(0, lastSlash + 1) + relativePath;
}

/**
 * Recomposes parsed URI components into a URI reference string per RFC 3986 §5.3.
 */
export function recomposeUri(components: ParsedUri): string {
  let result = '';

  if (components.scheme !== undefined) {
    result += components.scheme + ':';
  }
  if (components.authority !== undefined) {
    result += '//' + components.authority;
  }
  result += components.path;
  if (components.query !== undefined) {
    result += '?' + components.query;
  }
  if (components.fragment !== undefined) {
    result += '#' + components.fragment;
  }

  return result;
}

/**
 * Resolves a URI reference `ref` against a `base` URI per RFC 3986 §5.2.2.
 * Uses strict mode by default (`options?.strict ?? true`).
 */
export function resolveReference(
  base: string,
  ref: string,
  options?: ResolveReferenceOptions,
): string {
  const strict = options?.strict ?? true;
  const baseParts = parseUri(base);
  const rawRefParts = parseUri(ref);

  const refScheme =
    !strict && rawRefParts.scheme === baseParts.scheme ? undefined : rawRefParts.scheme;

  let targetScheme: string | undefined;
  let targetAuthority: string | undefined;
  let targetPath: string;
  let targetQuery: string | undefined;

  if (refScheme !== undefined) {
    targetScheme = refScheme;
    targetAuthority = rawRefParts.authority;
    targetPath = removeDotSegments(rawRefParts.path);
    targetQuery = rawRefParts.query;
  } else {
    if (rawRefParts.authority !== undefined) {
      targetAuthority = rawRefParts.authority;
      targetPath = removeDotSegments(rawRefParts.path);
      targetQuery = rawRefParts.query;
    } else {
      if (rawRefParts.path === '') {
        targetPath = baseParts.path;
        targetQuery = rawRefParts.query !== undefined ? rawRefParts.query : baseParts.query;
      } else {
        if (rawRefParts.path.startsWith('/')) {
          targetPath = removeDotSegments(rawRefParts.path);
        } else {
          targetPath = removeDotSegments(mergePaths(baseParts, rawRefParts.path));
        }
        targetQuery = rawRefParts.query;
      }
      targetAuthority = baseParts.authority;
    }
    targetScheme = baseParts.scheme;
  }

  return recomposeUri({
    scheme: targetScheme,
    authority: targetAuthority,
    path: targetPath,
    query: targetQuery,
    fragment: rawRefParts.fragment,
  });
}

/**
 * Applies minimal RFC 3986 §6.2.2 syntax-based normalization plus empty-port removal:
 * - Lowercases scheme and host (keeping userinfo case-sensitive per §6.2.2.1).
 * - Decodes `%XX` octets for unreserved characters (`A-Za-z0-9-._~`) prior to dot-segment removal.
 * - Uppercases hex digits of remaining valid `%XX` triplets across components.
 * - Applies `removeDotSegments` to the path component.
 * - Removes empty port delimiters (e.g., `example.com:` -> `example.com`).
 *
 * Preserves undefined vs. empty components and leaves non-ASCII IRI characters intact.
 * Scheme-based §6.2.3 normalizations (default ports, empty path -> `/`) are out of scope.
 */
export function normalizeUri(uri: string): string {
  const parsed = parseUri(uri);
  const scheme = parsed.scheme !== undefined ? parsed.scheme.toLowerCase() : undefined;
  const authority =
    parsed.authority !== undefined ? normalizeAuthority(parsed.authority) : undefined;
  // Decode unreserved triplets (including `%2e` -> `.`) before running removeDotSegments (§6.2.2.2 -> §6.2.2.3).
  const path = removeDotSegments(normalizePercentEncoding(parsed.path));
  const query = parsed.query !== undefined ? normalizePercentEncoding(parsed.query) : undefined;
  const fragment =
    parsed.fragment !== undefined ? normalizePercentEncoding(parsed.fragment) : undefined;

  return recomposeUri({
    scheme,
    authority,
    path,
    query,
    fragment,
  });
}
