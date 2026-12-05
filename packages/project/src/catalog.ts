import type { Diagnostic, SourceRange } from '@xmlens/core';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { resolveReference } from './uri';

/**
 * OASIS XML Catalogs 1.1 specification namespace URI (`§4`).
 */
export const XML_CATALOG_NAMESPACE = 'urn:oasis:names:tc:entity:xmlns:xml:catalog';

const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';

/**
 * Default maximum `nextCatalog` traversal depth (`ADR-0009` resource cap alignment).
 */
export const DEFAULT_MAX_CATALOG_DEPTH = 16;

/**
 * Default maximum total catalog evaluations allowed in one resolution query.
 */
export const DEFAULT_MAX_CATALOG_VISITS = 256;

/**
 * Default maximum diagnostics collected when parsing a catalog document.
 */
export const DEFAULT_MAX_CATALOG_DIAGNOSTICS = 100;

/**
 * Semantic diagnostic message keys emitted by `parseCatalog`.
 * Registered as string constants here; locale entries in `locales/*.json` are added
 * when UI surfaces expose catalog diagnostics.
 */
export const CATALOG_DIAGNOSTIC_KEYS = {
  XML_ERROR: 'diagnostics.catalog.xmlError',
  EMPTY_DOCUMENT: 'diagnostics.catalog.emptyDocument',
  UNEXPECTED_ROOT: 'diagnostics.catalog.unexpectedRoot',
  INVALID_STRUCTURE: 'diagnostics.catalog.invalidStructure',
  MISSING_ATTRIBUTE: 'diagnostics.catalog.missingAttribute',
  INVALID_PREFER: 'diagnostics.catalog.invalidPrefer',
  UNSUPPORTED_ENTRY: 'diagnostics.catalog.unsupportedEntry',
  EXTERNAL_DTD_IGNORED: 'diagnostics.catalog.externalDtdIgnored',
  DTD_ENTITY_EXPANSION_DISABLED: 'diagnostics.catalog.dtdEntityExpansionDisabled',
} as const;

export type PreferMode = 'public' | 'system';

export interface PublicCatalogEntry {
  readonly kind: 'public';
  readonly publicId: string;
  readonly rawPublicId: string;
  readonly uri: string;
  readonly rawUri: string;
  readonly prefer: PreferMode;
  readonly base: string;
  readonly range: SourceRange;
}

export interface SystemCatalogEntry {
  readonly kind: 'system';
  readonly systemId: string;
  readonly rawSystemId: string;
  readonly uri: string;
  readonly rawUri: string;
  readonly base: string;
  readonly range: SourceRange;
}

export interface RewriteSystemCatalogEntry {
  readonly kind: 'rewriteSystem';
  readonly systemIdStartString: string;
  readonly rawSystemIdStartString: string;
  readonly rewritePrefix: string;
  readonly rawRewritePrefix: string;
  readonly base: string;
  readonly range: SourceRange;
}

export interface UriCatalogEntry {
  readonly kind: 'uri';
  readonly name: string;
  readonly rawName: string;
  readonly uri: string;
  readonly rawUri: string;
  readonly base: string;
  readonly range: SourceRange;
}

export interface RewriteUriCatalogEntry {
  readonly kind: 'rewriteURI';
  readonly uriStartString: string;
  readonly rawUriStartString: string;
  readonly rewritePrefix: string;
  readonly rawRewritePrefix: string;
  readonly base: string;
  readonly range: SourceRange;
}

export interface NextCatalogEntry {
  readonly kind: 'nextCatalog';
  readonly catalog: string;
  readonly rawCatalog: string;
  readonly base: string;
  readonly range: SourceRange;
}

export type CatalogEntry =
  | PublicCatalogEntry
  | SystemCatalogEntry
  | RewriteSystemCatalogEntry
  | UriCatalogEntry
  | RewriteUriCatalogEntry
  | NextCatalogEntry;

export interface Catalog {
  readonly catalogUri: string;
  readonly prefer: PreferMode;
  readonly base: string;
  readonly entries: readonly CatalogEntry[];
  readonly hasUnsupportedEntries: boolean;
}

export interface ParseCatalogOptions {
  /** Default `prefer` mode when omitted on `<catalog>` (§4.1.1; XMLens default: `'system'`). */
  readonly defaultPrefer?: PreferMode;
  /** Maximum diagnostics to collect per parse (default: 100). */
  readonly maxDiagnostics?: number;
}

export type ParseCatalogResult =
  | {
      readonly ok: true;
      readonly catalog: Catalog;
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly ok: false;
      readonly diagnostics: readonly Diagnostic[];
    };

export interface CatalogQuery {
  readonly systemId?: string;
  readonly publicId?: string;
  readonly uri?: string;
}

export interface ResolveCatalogOptions {
  /** Maximum `nextCatalog` nesting depth (default: `DEFAULT_MAX_CATALOG_DEPTH`). */
  readonly maxDepth?: number;
  /** Maximum number of catalog documents inspected per query (default: `DEFAULT_MAX_CATALOG_VISITS`). */
  readonly maxVisits?: number;
  /** Optional catalog lookup table (keyed by catalog URI) for `nextCatalog` targets. */
  readonly catalogsByUri?: ReadonlyMap<string, Catalog>;
}

export type CatalogTraceStep =
  | {
      readonly kind: 'visit-catalog';
      readonly catalogUri: string;
      readonly depth: number;
    }
  | {
      readonly kind: 'urn-publicid-unwrapped';
      readonly target: 'publicId' | 'systemId' | 'uri';
      readonly rawUrn: string;
      readonly publicId: string;
    }
  | {
      readonly kind: 'urn-publicid-conflict';
      readonly rawPublicId: string;
      readonly rawSystemUrn: string;
      readonly unwrappedPublicId: string;
    }
  | {
      readonly kind: 'matched-system';
      readonly catalogUri: string;
      readonly systemId: string;
      readonly resolvedUri: string;
    }
  | {
      readonly kind: 'matched-rewrite-system';
      readonly catalogUri: string;
      readonly systemIdStartString: string;
      readonly rewritePrefix: string;
      readonly resolvedUri: string;
    }
  | {
      readonly kind: 'matched-public';
      readonly catalogUri: string;
      readonly publicId: string;
      readonly prefer: PreferMode;
      readonly resolvedUri: string;
    }
  | {
      readonly kind: 'skipped-public-prefer-system';
      readonly catalogUri: string;
      readonly publicId: string;
    }
  | {
      readonly kind: 'matched-uri';
      readonly catalogUri: string;
      readonly name: string;
      readonly resolvedUri: string;
    }
  | {
      readonly kind: 'matched-rewrite-uri';
      readonly catalogUri: string;
      readonly uriStartString: string;
      readonly rewritePrefix: string;
      readonly resolvedUri: string;
    }
  | {
      readonly kind: 'next-catalog-queued';
      readonly fromCatalogUri: string;
      readonly targetCatalogUri: string;
      readonly depth: number;
    }
  | {
      readonly kind: 'next-catalog-skipped';
      readonly fromCatalogUri: string;
      readonly targetCatalogUri: string;
      readonly depth: number;
      readonly reason: 'cycle' | 'max-depth' | 'not-loaded';
    }
  | {
      readonly kind: 'aborted';
      readonly reason: 'max-visits' | 'empty-query';
      readonly limit?: number;
    };

export type CatalogLocateOutcome =
  | {
      readonly ok: true;
      readonly uri: string;
      readonly trace: readonly CatalogTraceStep[];
    }
  | {
      readonly ok: false;
      readonly reason: 'not-found';
      readonly trace: readonly CatalogTraceStep[];
    };

const UPPER_HEX = '0123456789ABCDEF';
const GENERAL_ENTITY_DECL_RE = /<!ENTITY\s+(?!%)([^\s<>'"&%;]+)/g;
const URN_PUBLICID_PREFIX = 'urn:publicid:';
const URN_PUBLICID_TOKEN_RE = /\+|[:;]|%(?:2B|3A|2F|3B|27|3F|23|25)/gi;

const DEFERRED_OR_UNSUPPORTED_CATALOG_ELEMENTS = new Set([
  'delegatePublic',
  'delegateSystem',
  'delegateURI',
  'systemSuffix',
  'uriSuffix',
]);

function clampOffset(position: number, inputLength: number): number {
  if (position < 0) {
    return 0;
  }
  if (position > inputLength) {
    return inputLength;
  }
  return position;
}

function stripLeadingSaxesPosition(rawMessage: string, line: number, column: number): string {
  const prefix = `${line}:${column}: `;
  if (rawMessage.startsWith(prefix)) {
    return rawMessage.slice(prefix.length);
  }
  return rawMessage.replace(/^\d+:\d+:\s*/, '');
}

function encodeByteHex(byte: number): string {
  return '%' + (UPPER_HEX[(byte >> 4) & 0x0f] ?? '') + (UPPER_HEX[byte & 0x0f] ?? '');
}

/**
 * Encodes a Unicode scalar value as UTF-8 `%HH` uppercase triplets in pure ES2022
 * without relying on DOM `TextEncoder` or `encodeURI`.
 */
function encodeCodePointUtf8Percent(codePoint: number): string {
  if (codePoint <= 0x7f) {
    return encodeByteHex(codePoint);
  }
  if (codePoint <= 0x7ff) {
    return encodeByteHex(0xc0 | (codePoint >> 6)) + encodeByteHex(0x80 | (codePoint & 0x3f));
  }
  // Lone UTF-16 surrogates are mapped to U+FFFD replacement bytes safely.
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
    return '%EF%BF%BD';
  }
  if (codePoint <= 0xffff) {
    return (
      encodeByteHex(0xe0 | (codePoint >> 12)) +
      encodeByteHex(0x80 | ((codePoint >> 6) & 0x3f)) +
      encodeByteHex(0x80 | (codePoint & 0x3f))
    );
  }
  return (
    encodeByteHex(0xf0 | (codePoint >> 18)) +
    encodeByteHex(0x80 | ((codePoint >> 12) & 0x3f)) +
    encodeByteHex(0x80 | ((codePoint >> 6) & 0x3f)) +
    encodeByteHex(0x80 | (codePoint & 0x3f))
  );
}

/**
 * Checks whether an ASCII byte is disallowed under OASIS XML Catalogs 1.1 §6.3:
 * all non-ASCII (> 0x7F) plus RFC 2396 §2.4 excluded characters
 * (`#x00-#x1F`, `#x7F`, space, `<`, `>`, `"`, `{`, `}`, `|`, `\`, `^`, `` ` ``),
 * explicitly exempting `#`, `%`, `[`, and `]`.
 */
function isCatalogUriDisallowedCodePoint(codePoint: number): boolean {
  if (codePoint > 0x7f) {
    return true;
  }
  if (codePoint <= 0x20 || codePoint === 0x7f) {
    return true;
  }
  switch (codePoint) {
    case 0x22: // "
    case 0x3c: // <
    case 0x3e: // >
    case 0x5c: // \
    case 0x5e: // ^
    case 0x60: // `
    case 0x7b: // {
    case 0x7c: // |
    case 0x7d: // }
      return true;
    default:
      return false;
  }
}

/**
 * Normalizes a public identifier per OASIS XML Catalogs 1.1 §6.2:
 * strips leading/trailing XML whitespace and collapses internal XML whitespace runs
 * to a single ASCII space (`#x20`).
 */
export function normalizePublicId(publicId: string): string {
  return publicId.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').replace(/[ \t\r\n]+/g, ' ');
}

/**
 * Unwraps a `urn:publicid:` URN into a normalized public identifier per
 * OASIS XML Catalogs 1.1 §6.4 (RFC 3151). Returns `null` when the input does
 * not begin with `urn:publicid:`.
 */
export function unwrapPublicIdUrn(urn: string): string | null {
  if (!urn.startsWith(URN_PUBLICID_PREFIX)) {
    return null;
  }

  const body = urn.slice(URN_PUBLICID_PREFIX.length);
  const unwrapped = body.replace(URN_PUBLICID_TOKEN_RE, (token) => {
    switch (token.toUpperCase()) {
      case '+':
        return ' ';
      case ':':
        return '//';
      case ';':
        return '::';
      case '%2B':
        return '+';
      case '%3A':
        return ':';
      case '%2F':
        return '/';
      case '%3B':
        return ';';
      case '%27':
        return "'";
      case '%3F':
        return '?';
      case '%23':
        return '#';
      case '%25':
        return '%';
      default:
        return token;
    }
  });

  // §6.4: unwrapped public identifiers must be normalized per §6.2.
  return normalizePublicId(unwrapped);
}

/**
 * Normalizes a system identifier or URI reference per OASIS XML Catalogs 1.1 §6.3:
 * encodes non-ASCII characters and RFC 2396 §2.4 excluded characters (except `#`, `%`, `[`, `]`)
 * as UTF-8 uppercase `%HH` octets. Idempotent.
 */
export function normalizeCatalogUri(uri: string): string {
  let out = '';
  let i = 0;

  while (i < uri.length) {
    const codePoint = uri.codePointAt(i);
    if (codePoint === undefined) {
      break;
    }
    const unitStep = codePoint > 0xffff ? 2 : 1;
    if (isCatalogUriDisallowedCodePoint(codePoint)) {
      out += encodeCodePointUtf8Percent(codePoint);
    } else {
      out += uri.slice(i, i + unitStep);
    }
    i += unitStep;
  }

  return out;
}

function getUnprefixedAttribute(tag: SaxesTagNS, localName: string): string | undefined {
  for (const attr of Object.values(tag.attributes)) {
    if ((attr.uri === '' || attr.uri === XML_CATALOG_NAMESPACE) && attr.local === localName) {
      return attr.value;
    }
  }
  return undefined;
}

function getXmlBaseAttribute(tag: SaxesTagNS): string | undefined {
  for (const attr of Object.values(tag.attributes)) {
    if ((attr.uri === XML_NAMESPACE && attr.local === 'base') || attr.name === 'xml:base') {
      return attr.value;
    }
  }
  return undefined;
}

interface ElementFrame {
  readonly kind: 'catalog' | 'group' | 'entry' | 'foreign';
  readonly namespace: string;
  readonly localName: string;
  readonly base: string;
  readonly prefer: PreferMode;
}

/**
 * Parses an OASIS XML Catalogs 1.1 document without throwing.
 *
 * Security posture (`AGENTS.md` §4.2.5): external DTD subsets and entities are never
 * fetched, and internal `<!ENTITY>` declarations are never expanded.
 */
export function parseCatalog(
  xml: string,
  catalogUri: string,
  options?: ParseCatalogOptions,
): ParseCatalogResult {
  const defaultPrefer: PreferMode = options?.defaultPrefer ?? 'system';
  const maxDiagnostics = Math.max(1, options?.maxDiagnostics ?? DEFAULT_MAX_CATALOG_DIAGNOSTICS);

  const parser = new SaxesParser({ xmlns: true, position: true });
  const diagnostics: Diagnostic[] = [];
  const entries: CatalogEntry[] = [];
  const stack: ElementFrame[] = [];
  const seenDiagKeys = new Set<string>();
  const declaredGeneralEntities = new Set<string>();

  let hasError = false;
  let hasExternalDtd = false;
  let doctypeRange: SourceRange | undefined;
  let rootChecked = false;
  let rootPrefer: PreferMode = defaultPrefer;
  let rootBase: string = catalogUri;
  let hasUnsupportedEntries = false;

  const currentRange = (): SourceRange => ({
    line: parser.line,
    column: parser.column + 1,
    offset: clampOffset(parser.position, xml.length),
  });

  const pushDiagnostic = (diag: Diagnostic): void => {
    if (diag.severity === 'error') {
      hasError = true;
    }
    const key = `${diag.code}|${diag.range?.offset ?? -1}|${String(diag.params?.element ?? diag.params?.detail ?? '')}`;
    if (seenDiagKeys.has(key) || diagnostics.length >= maxDiagnostics) {
      return;
    }
    seenDiagKeys.add(key);
    diagnostics.push(diag);
  };

  const requireAttr = (
    tag: SaxesTagNS,
    attrName: string,
    range: SourceRange,
  ): string | undefined => {
    const val = getUnprefixedAttribute(tag, attrName);
    if (val === undefined) {
      pushDiagnostic({
        severity: 'error',
        code: 'CATALOG_MISSING_ATTRIBUTE',
        messageKey: CATALOG_DIAGNOSTIC_KEYS.MISSING_ATTRIBUTE,
        params: { element: tag.local, attribute: attrName },
        range,
        source: 'resolver',
      });
      return undefined;
    }
    return val;
  };

  parser.on('doctype', (doctypeContent) => {
    doctypeRange ??= currentRange();
    const bracketIndex = doctypeContent.indexOf('[');
    const header = bracketIndex >= 0 ? doctypeContent.slice(0, bracketIndex) : doctypeContent;
    if (/\b(?:SYSTEM|PUBLIC)\b/.test(header)) {
      hasExternalDtd = true;
    }

    if (bracketIndex >= 0) {
      const internalSubset = doctypeContent.slice(bracketIndex + 1);
      GENERAL_ENTITY_DECL_RE.lastIndex = 0;
      let match = GENERAL_ENTITY_DECL_RE.exec(internalSubset);
      while (match !== null) {
        if (match[1]) {
          declaredGeneralEntities.add(match[1]);
        }
        match = GENERAL_ENTITY_DECL_RE.exec(internalSubset);
      }
    }
  });

  parser.on('opentag', (tag) => {
    const range = currentRange();
    const parent = stack[stack.length - 1];
    const inheritedBase = parent ? parent.base : catalogUri;
    const inheritedPrefer = parent ? parent.prefer : defaultPrefer;

    const xmlBaseAttr = getXmlBaseAttribute(tag);
    const nextBase =
      xmlBaseAttr !== undefined ? resolveReference(inheritedBase, xmlBaseAttr) : inheritedBase;

    if (!rootChecked) {
      rootChecked = true;
      if (tag.uri !== XML_CATALOG_NAMESPACE || tag.local !== 'catalog') {
        pushDiagnostic({
          severity: 'error',
          code: 'CATALOG_UNEXPECTED_ROOT',
          messageKey: CATALOG_DIAGNOSTIC_KEYS.UNEXPECTED_ROOT,
          params: { element: tag.local, namespace: tag.uri },
          range,
          source: 'resolver',
        });
        stack.push({
          kind: 'foreign',
          namespace: tag.uri,
          localName: tag.local,
          base: nextBase,
          prefer: inheritedPrefer,
        });
        return;
      }

      let catalogPrefer = defaultPrefer;
      const preferAttr = getUnprefixedAttribute(tag, 'prefer');
      if (preferAttr !== undefined) {
        if (preferAttr === 'public' || preferAttr === 'system') {
          catalogPrefer = preferAttr;
        } else {
          pushDiagnostic({
            severity: 'warning',
            code: 'CATALOG_INVALID_PREFER',
            messageKey: CATALOG_DIAGNOSTIC_KEYS.INVALID_PREFER,
            params: { element: tag.local, value: preferAttr },
            range,
            source: 'resolver',
          });
        }
      }

      rootPrefer = catalogPrefer;
      rootBase = nextBase;
      stack.push({
        kind: 'catalog',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: catalogPrefer,
      });
      return;
    }

    // Foreign-namespace extension elements inside <catalog>/<group> are ignored per OASIS §4.
    if (tag.uri !== XML_CATALOG_NAMESPACE) {
      stack.push({
        kind: 'foreign',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (parent?.kind === 'foreign') {
      stack.push({
        kind: 'foreign',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (!parent || (parent.kind !== 'catalog' && parent.kind !== 'group')) {
      pushDiagnostic({
        severity: 'error',
        code: 'CATALOG_INVALID_STRUCTURE',
        messageKey: CATALOG_DIAGNOSTIC_KEYS.INVALID_STRUCTURE,
        params: { element: tag.local },
        range,
        source: 'resolver',
      });
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'group') {
      let groupPrefer = inheritedPrefer;
      const preferAttr = getUnprefixedAttribute(tag, 'prefer');
      if (preferAttr !== undefined) {
        if (preferAttr === 'public' || preferAttr === 'system') {
          groupPrefer = preferAttr;
        } else {
          pushDiagnostic({
            severity: 'warning',
            code: 'CATALOG_INVALID_PREFER',
            messageKey: CATALOG_DIAGNOSTIC_KEYS.INVALID_PREFER,
            params: { element: tag.local, value: preferAttr },
            range,
            source: 'resolver',
          });
        }
      }

      stack.push({
        kind: 'group',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: groupPrefer,
      });
      return;
    }

    if (tag.local === 'catalog') {
      pushDiagnostic({
        severity: 'error',
        code: 'CATALOG_INVALID_STRUCTURE',
        messageKey: CATALOG_DIAGNOSTIC_KEYS.INVALID_STRUCTURE,
        params: { element: tag.local },
        range,
        source: 'resolver',
      });
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'public') {
      const rawPublicId = requireAttr(tag, 'publicId', range);
      const rawUri = requireAttr(tag, 'uri', range);
      if (rawPublicId !== undefined && rawUri !== undefined) {
        const unwrapped = unwrapPublicIdUrn(rawPublicId);
        entries.push({
          kind: 'public',
          publicId: unwrapped ?? normalizePublicId(rawPublicId),
          rawPublicId,
          uri: resolveReference(nextBase, rawUri),
          rawUri,
          prefer: inheritedPrefer,
          base: nextBase,
          range,
        });
      }
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'system') {
      const rawSystemId = requireAttr(tag, 'systemId', range);
      const rawUri = requireAttr(tag, 'uri', range);
      if (rawSystemId !== undefined && rawUri !== undefined) {
        entries.push({
          kind: 'system',
          systemId: normalizeCatalogUri(rawSystemId),
          rawSystemId,
          uri: resolveReference(nextBase, rawUri),
          rawUri,
          base: nextBase,
          range,
        });
      }
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'rewriteSystem') {
      const rawSystemIdStartString = requireAttr(tag, 'systemIdStartString', range);
      const rawRewritePrefix = requireAttr(tag, 'rewritePrefix', range);
      if (rawSystemIdStartString !== undefined && rawRewritePrefix !== undefined) {
        entries.push({
          kind: 'rewriteSystem',
          systemIdStartString: normalizeCatalogUri(rawSystemIdStartString),
          rawSystemIdStartString,
          rewritePrefix: resolveReference(nextBase, rawRewritePrefix),
          rawRewritePrefix,
          base: nextBase,
          range,
        });
      }
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'uri') {
      const rawName = requireAttr(tag, 'name', range);
      const rawUri = requireAttr(tag, 'uri', range);
      if (rawName !== undefined && rawUri !== undefined) {
        entries.push({
          kind: 'uri',
          name: normalizeCatalogUri(rawName),
          rawName,
          uri: resolveReference(nextBase, rawUri),
          rawUri,
          base: nextBase,
          range,
        });
      }
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'rewriteURI') {
      const rawUriStartString = requireAttr(tag, 'uriStartString', range);
      const rawRewritePrefix = requireAttr(tag, 'rewritePrefix', range);
      if (rawUriStartString !== undefined && rawRewritePrefix !== undefined) {
        entries.push({
          kind: 'rewriteURI',
          uriStartString: normalizeCatalogUri(rawUriStartString),
          rawUriStartString,
          rewritePrefix: resolveReference(nextBase, rawRewritePrefix),
          rawRewritePrefix,
          base: nextBase,
          range,
        });
      }
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    if (tag.local === 'nextCatalog') {
      const rawCatalog = requireAttr(tag, 'catalog', range);
      if (rawCatalog !== undefined) {
        entries.push({
          kind: 'nextCatalog',
          catalog: resolveReference(nextBase, rawCatalog),
          rawCatalog,
          base: nextBase,
          range,
        });
      }
      stack.push({
        kind: 'entry',
        namespace: tag.uri,
        localName: tag.local,
        base: nextBase,
        prefer: inheritedPrefer,
      });
      return;
    }

    // Explicit visibility for deferred (`delegate*`, `*Suffix`) or unknown catalog-ns elements.
    hasUnsupportedEntries = true;
    pushDiagnostic({
      severity: 'warning',
      code: 'CATALOG_UNSUPPORTED_ENTRY',
      messageKey: CATALOG_DIAGNOSTIC_KEYS.UNSUPPORTED_ENTRY,
      params: {
        element: tag.local,
        deferred: DEFERRED_OR_UNSUPPORTED_CATALOG_ELEMENTS.has(tag.local) ? 1 : 0,
      },
      range,
      source: 'resolver',
    });
    stack.push({
      kind: 'entry',
      namespace: tag.uri,
      localName: tag.local,
      base: nextBase,
      prefer: inheritedPrefer,
    });
  });

  parser.on('closetag', () => {
    stack.pop();
  });

  parser.on('error', (err) => {
    const range = currentRange();
    const detail = stripLeadingSaxesPosition(err.message, parser.line, parser.column);
    if (detail === 'document must contain a root element.' || detail === 'unexpected end.') {
      pushDiagnostic({
        severity: 'error',
        code: 'CATALOG_EMPTY_DOCUMENT',
        messageKey: CATALOG_DIAGNOSTIC_KEYS.EMPTY_DOCUMENT,
        params: { detail },
        range,
        source: 'resolver',
      });
      return;
    }

    pushDiagnostic({
      severity: 'error',
      code: 'CATALOG_XML_ERROR',
      messageKey: CATALOG_DIAGNOSTIC_KEYS.XML_ERROR,
      params: { detail },
      range,
      source: 'resolver',
    });
  });

  try {
    parser.write(xml).close();
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    pushDiagnostic({
      severity: 'error',
      code: 'CATALOG_XML_ERROR',
      messageKey: CATALOG_DIAGNOSTIC_KEYS.XML_ERROR,
      params: { detail },
      range: currentRange(),
      source: 'resolver',
    });
  }

  if (declaredGeneralEntities.size > 0) {
    pushDiagnostic({
      severity: 'warning',
      code: 'CATALOG_DTD_ENTITY_EXPANSION_DISABLED',
      messageKey: CATALOG_DIAGNOSTIC_KEYS.DTD_ENTITY_EXPANSION_DISABLED,
      params: { count: declaredGeneralEntities.size },
      source: 'resolver',
      ...(doctypeRange ? { range: doctypeRange } : {}),
    });
  }

  if (hasExternalDtd) {
    pushDiagnostic({
      severity: 'warning',
      code: 'CATALOG_EXTERNAL_DTD_IGNORED',
      messageKey: CATALOG_DIAGNOSTIC_KEYS.EXTERNAL_DTD_IGNORED,
      params: {},
      source: 'resolver',
      ...(doctypeRange ? { range: doctypeRange } : {}),
    });
  }

  if (!rootChecked && !hasError) {
    pushDiagnostic({
      severity: 'error',
      code: 'CATALOG_EMPTY_DOCUMENT',
      messageKey: CATALOG_DIAGNOSTIC_KEYS.EMPTY_DOCUMENT,
      params: { detail: 'Catalog document has no root element.' },
      range: { line: 1, column: 1, offset: 0 },
      source: 'resolver',
    });
  }

  if (hasError) {
    return {
      ok: false,
      diagnostics,
    };
  }

  return {
    ok: true,
    catalog: {
      catalogUri,
      prefer: rootPrefer,
      base: rootBase,
      entries,
      hasUnsupportedEntries,
    },
    diagnostics,
  };
}

interface CatalogQueueItem {
  readonly catalog: Catalog;
  readonly depth: number;
}

function buildCatalogLookup(
  catalogs: readonly Catalog[],
  catalogsByUri?: ReadonlyMap<string, Catalog>,
): Map<string, Catalog> {
  const map = new Map<string, Catalog>();
  const register = (catalog: Catalog): void => {
    map.set(catalog.catalogUri, catalog);
    map.set(normalizeCatalogUri(catalog.catalogUri), catalog);
  };

  for (const catalog of catalogs) {
    register(catalog);
  }
  if (catalogsByUri) {
    for (const [uri, catalog] of catalogsByUri) {
      map.set(uri, catalog);
      map.set(normalizeCatalogUri(uri), catalog);
      register(catalog);
    }
  }
  return map;
}

function enqueueNextCatalogs(
  catalog: Catalog,
  currentDepth: number,
  maxDepth: number,
  lookup: ReadonlyMap<string, Catalog>,
  visitedUris: ReadonlySet<string>,
  queue: CatalogQueueItem[],
  trace: CatalogTraceStep[],
): void {
  const toInsert: CatalogQueueItem[] = [];

  for (const entry of catalog.entries) {
    if (entry.kind !== 'nextCatalog') {
      continue;
    }

    const nextDepth = currentDepth + 1;
    const targetKey = normalizeCatalogUri(entry.catalog);

    if (visitedUris.has(targetKey)) {
      trace.push({
        kind: 'next-catalog-skipped',
        fromCatalogUri: catalog.catalogUri,
        targetCatalogUri: entry.catalog,
        depth: nextDepth,
        reason: 'cycle',
      });
      continue;
    }

    if (nextDepth > maxDepth) {
      trace.push({
        kind: 'next-catalog-skipped',
        fromCatalogUri: catalog.catalogUri,
        targetCatalogUri: entry.catalog,
        depth: nextDepth,
        reason: 'max-depth',
      });
      continue;
    }

    const targetCatalog = lookup.get(targetKey) ?? lookup.get(entry.catalog);
    if (!targetCatalog) {
      trace.push({
        kind: 'next-catalog-skipped',
        fromCatalogUri: catalog.catalogUri,
        targetCatalogUri: entry.catalog,
        depth: nextDepth,
        reason: 'not-loaded',
      });
      continue;
    }

    trace.push({
      kind: 'next-catalog-queued',
      fromCatalogUri: catalog.catalogUri,
      targetCatalogUri: entry.catalog,
      depth: nextDepth,
    });
    toInsert.push({ catalog: targetCatalog, depth: nextDepth });
  }

  // OASIS XML Catalogs 1.1 §7.1.2 / §7.2.2: `nextCatalog` entries are inserted immediately
  // after the current catalog in document order.
  for (let i = toInsert.length - 1; i >= 0; i -= 1) {
    const item = toInsert[i];
    if (item) {
      queue.unshift(item);
    }
  }
}

function resolveExternalIdentifier(
  catalogs: readonly Catalog[],
  rawSystemId: string | undefined,
  rawPublicId: string | undefined,
  options: ResolveCatalogOptions | undefined,
): CatalogLocateOutcome {
  const trace: CatalogTraceStep[] = [];
  const maxDepth = Math.max(0, options?.maxDepth ?? DEFAULT_MAX_CATALOG_DEPTH);
  const maxVisits = Math.max(1, options?.maxVisits ?? DEFAULT_MAX_CATALOG_VISITS);

  let effectivePublicId: string | undefined;
  if (rawPublicId !== undefined) {
    const unwrapped = unwrapPublicIdUrn(rawPublicId);
    if (unwrapped !== null) {
      effectivePublicId = unwrapped;
      trace.push({
        kind: 'urn-publicid-unwrapped',
        target: 'publicId',
        rawUrn: rawPublicId,
        publicId: unwrapped,
      });
    } else {
      effectivePublicId = normalizePublicId(rawPublicId);
    }
  }

  let effectiveSystemId: string | undefined =
    rawSystemId !== undefined ? normalizeCatalogUri(rawSystemId) : undefined;

  // OASIS XML Catalogs 1.1 §7.1.1: unwrap `urn:publicid:` system identifiers and resolve conflicts.
  if (rawSystemId !== undefined && rawSystemId.startsWith(URN_PUBLICID_PREFIX)) {
    const unwrappedSystem = unwrapPublicIdUrn(rawSystemId);
    if (unwrappedSystem !== null) {
      if (effectivePublicId === undefined) {
        trace.push({
          kind: 'urn-publicid-unwrapped',
          target: 'systemId',
          rawUrn: rawSystemId,
          publicId: unwrappedSystem,
        });
        effectivePublicId = unwrappedSystem;
        effectiveSystemId = undefined;
      } else if (effectivePublicId === unwrappedSystem) {
        trace.push({
          kind: 'urn-publicid-unwrapped',
          target: 'systemId',
          rawUrn: rawSystemId,
          publicId: unwrappedSystem,
        });
        effectiveSystemId = undefined;
      } else {
        trace.push({
          kind: 'urn-publicid-conflict',
          rawPublicId: rawPublicId ?? effectivePublicId,
          rawSystemUrn: rawSystemId,
          unwrappedPublicId: unwrappedSystem,
        });
        // §7.1.1 recovery: discard the conflicting system identifier and keep original publicId.
        effectiveSystemId = undefined;
      }
    }
  }

  const lookup = buildCatalogLookup(catalogs, options?.catalogsByUri);
  const queue: CatalogQueueItem[] = catalogs.map((catalog) => ({ catalog, depth: 0 }));
  const visitedUris = new Set<string>();
  let visits = 0;

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
      continue;
    }

    const catalogKey = normalizeCatalogUri(current.catalog.catalogUri);
    if (visitedUris.has(catalogKey)) {
      continue;
    }

    if (visits >= maxVisits) {
      trace.push({ kind: 'aborted', reason: 'max-visits', limit: maxVisits });
      break;
    }

    visitedUris.add(catalogKey);
    visits += 1;
    trace.push({
      kind: 'visit-catalog',
      catalogUri: current.catalog.catalogUri,
      depth: current.depth,
    });

    if (effectiveSystemId !== undefined) {
      // §7.1.2 step 2: exact `system` match (first in document order).
      for (const entry of current.catalog.entries) {
        if (entry.kind === 'system' && entry.systemId === effectiveSystemId) {
          trace.push({
            kind: 'matched-system',
            catalogUri: current.catalog.catalogUri,
            systemId: entry.systemId,
            resolvedUri: entry.uri,
          });
          return { ok: true, uri: entry.uri, trace };
        }
      }

      // §7.1.2 step 3: `rewriteSystem` match (longest normalized `systemIdStartString` wins).
      let bestRewrite: RewriteSystemCatalogEntry | undefined;
      for (const entry of current.catalog.entries) {
        if (
          entry.kind === 'rewriteSystem' &&
          effectiveSystemId.startsWith(entry.systemIdStartString) &&
          (bestRewrite === undefined ||
            entry.systemIdStartString.length > bestRewrite.systemIdStartString.length)
        ) {
          bestRewrite = entry;
        }
      }
      if (bestRewrite !== undefined) {
        const resolvedUri =
          bestRewrite.rewritePrefix +
          effectiveSystemId.slice(bestRewrite.systemIdStartString.length);
        trace.push({
          kind: 'matched-rewrite-system',
          catalogUri: current.catalog.catalogUri,
          systemIdStartString: bestRewrite.systemIdStartString,
          rewritePrefix: bestRewrite.rewritePrefix,
          resolvedUri,
        });
        return { ok: true, uri: resolvedUri, trace };
      }
    }

    if (effectivePublicId !== undefined) {
      // §7.1.2 step 5: `public` match. When `systemId` is provided, only entries with
      // inherited `prefer === 'public'` are eligible.
      for (const entry of current.catalog.entries) {
        if (entry.kind === 'public' && entry.publicId === effectivePublicId) {
          if (effectiveSystemId !== undefined && entry.prefer !== 'public') {
            trace.push({
              kind: 'skipped-public-prefer-system',
              catalogUri: current.catalog.catalogUri,
              publicId: entry.publicId,
            });
            continue;
          }
          trace.push({
            kind: 'matched-public',
            catalogUri: current.catalog.catalogUri,
            publicId: entry.publicId,
            prefer: entry.prefer,
            resolvedUri: entry.uri,
          });
          return { ok: true, uri: entry.uri, trace };
        }
      }
    }

    // §7.1.2 step 7: enqueue `nextCatalog` entries immediately after the current catalog.
    enqueueNextCatalogs(
      current.catalog,
      current.depth,
      maxDepth,
      lookup,
      visitedUris,
      queue,
      trace,
    );
  }

  return { ok: false, reason: 'not-found', trace };
}

function resolveUriReference(
  catalogs: readonly Catalog[],
  rawUri: string,
  options: ResolveCatalogOptions | undefined,
): CatalogLocateOutcome {
  // OASIS XML Catalogs 1.1 §7.2.1: a `urn:publicid:` URI reference unwraps to a public
  // identifier and resolves via §7.1 external identifier resolution without a systemId.
  if (rawUri.startsWith(URN_PUBLICID_PREFIX)) {
    const unwrapped = unwrapPublicIdUrn(rawUri);
    if (unwrapped !== null) {
      const outcome = resolveExternalIdentifier(catalogs, undefined, rawUri, options);
      return outcome;
    }
  }

  const trace: CatalogTraceStep[] = [];
  const maxDepth = Math.max(0, options?.maxDepth ?? DEFAULT_MAX_CATALOG_DEPTH);
  const maxVisits = Math.max(1, options?.maxVisits ?? DEFAULT_MAX_CATALOG_VISITS);
  const normalizedUri = normalizeCatalogUri(rawUri);

  const lookup = buildCatalogLookup(catalogs, options?.catalogsByUri);
  const queue: CatalogQueueItem[] = catalogs.map((catalog) => ({ catalog, depth: 0 }));
  const visitedUris = new Set<string>();
  let visits = 0;

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
      continue;
    }

    const catalogKey = normalizeCatalogUri(current.catalog.catalogUri);
    if (visitedUris.has(catalogKey)) {
      continue;
    }

    if (visits >= maxVisits) {
      trace.push({ kind: 'aborted', reason: 'max-visits', limit: maxVisits });
      break;
    }

    visitedUris.add(catalogKey);
    visits += 1;
    trace.push({
      kind: 'visit-catalog',
      catalogUri: current.catalog.catalogUri,
      depth: current.depth,
    });

    // §7.2.2 step 2: exact `uri` match (first in document order).
    for (const entry of current.catalog.entries) {
      if (entry.kind === 'uri' && entry.name === normalizedUri) {
        trace.push({
          kind: 'matched-uri',
          catalogUri: current.catalog.catalogUri,
          name: entry.name,
          resolvedUri: entry.uri,
        });
        return { ok: true, uri: entry.uri, trace };
      }
    }

    // §7.2.2 step 3: `rewriteURI` match (longest normalized `uriStartString` wins).
    let bestRewrite: RewriteUriCatalogEntry | undefined;
    for (const entry of current.catalog.entries) {
      if (
        entry.kind === 'rewriteURI' &&
        normalizedUri.startsWith(entry.uriStartString) &&
        (bestRewrite === undefined ||
          entry.uriStartString.length > bestRewrite.uriStartString.length)
      ) {
        bestRewrite = entry;
      }
    }
    if (bestRewrite !== undefined) {
      const resolvedUri =
        bestRewrite.rewritePrefix + normalizedUri.slice(bestRewrite.uriStartString.length);
      trace.push({
        kind: 'matched-rewrite-uri',
        catalogUri: current.catalog.catalogUri,
        uriStartString: bestRewrite.uriStartString,
        rewritePrefix: bestRewrite.rewritePrefix,
        resolvedUri,
      });
      return { ok: true, uri: resolvedUri, trace };
    }

    // §7.2.2 step 5: enqueue `nextCatalog` entries immediately after the current catalog.
    enqueueNextCatalogs(
      current.catalog,
      current.depth,
      maxDepth,
      lookup,
      visitedUris,
      queue,
      trace,
    );
  }

  return { ok: false, reason: 'not-found', trace };
}

/**
 * Resolves an external identifier (`systemId` / `publicId`) or URI reference (`uri`)
 * synchronously against parsed OASIS XML Catalogs 1.1 entries (`§7.1`, `§7.2`).
 *
 * Returns a typed outcome (`{ ok: true, uri, trace }` or `{ ok: false, reason: 'not-found', trace }`)
 * without performing any I/O or throwing.
 */
export function resolveCatalogEntry(
  catalogs: readonly Catalog[],
  query: CatalogQuery,
  options?: ResolveCatalogOptions,
): CatalogLocateOutcome {
  if (query.systemId !== undefined || query.publicId !== undefined) {
    return resolveExternalIdentifier(catalogs, query.systemId, query.publicId, options);
  }
  if (query.uri !== undefined) {
    return resolveUriReference(catalogs, query.uri, options);
  }
  return {
    ok: false,
    reason: 'not-found',
    trace: [{ kind: 'aborted', reason: 'empty-query' }],
  };
}
