import type { Diagnostic, SourceRange } from '@xmlens/core';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import type { ResourceNature } from './resourceResolver';

/**
 * Semantic diagnostic message keys emitted by reference extractors. Locale entries in
 * `locales/*.json` are added when UI surfaces render these diagnostics.
 */
export const REFERENCE_DIAGNOSTIC_KEYS = {
  XML_ERROR: 'diagnostics.reference.xmlError',
  ODD_SCHEMA_LOCATION: 'diagnostics.reference.oddSchemaLocation',
  EMPTY_REFERENCE: 'diagnostics.reference.emptyReference',
  DOCTYPE_UNPARSED: 'diagnostics.reference.doctypeUnparsed',
  EXTERNAL_ENTITIES_NOT_FETCHED: 'diagnostics.reference.externalEntitiesNotFetched',
} as const;

export const XSD_NAMESPACE = 'http://www.w3.org/2001/XMLSchema';
export const XSLT_NAMESPACE = 'http://www.w3.org/1999/XSL/Transform';
export const SCHEMATRON_NAMESPACE = 'http://purl.oclc.org/dsdl/schematron';
export const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';

export type ReferenceKind =
  | 'doctype'
  | 'xml-model'
  | 'xsi-schemaLocation'
  | 'xsi-noNamespaceSchemaLocation'
  | 'xs-import'
  | 'xs-include'
  | 'xs-redefine'
  | 'xsl-import'
  | 'xsl-include'
  | 'xsl-document'
  | 'sch-include';

/**
 * A reference that a document declares statically. Declared references are distinct from
 * explicit Project associations (scenarios) per `ADR-0009` §7.
 */
export interface DeclaredReference {
  readonly kind: ReferenceKind;
  /** Expected resource nature, used when locating the target. */
  readonly nature: ResourceNature;
  /** Raw reference text exactly as written (`systemId`, `href`, or `schemaLocation`). */
  readonly ref: string;
  /** DOCTYPE `PUBLIC` identifier, when declared. */
  readonly publicId?: string;
  /** Target namespace for `xs:import` and `xsi:schemaLocation` pairs. */
  readonly namespace?: string;
  /** Start of the declaring construct (`<`), 1-based line/column, UTF-16 offset. */
  readonly range: SourceRange;
}

export interface ReferenceExtractorInput {
  /** Decoded document text. */
  readonly text: string;
  /** URI of the document, recorded in diagnostics only. */
  readonly documentUri?: string;
}

export interface ExtractReferencesResult {
  /** `false` when the document is not well-formed; `references` then holds those found before the error. */
  readonly ok: boolean;
  readonly references: readonly DeclaredReference[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Pluggable, format-specific extractor (`ADR-0009` §7). Domain-specific extractors
 * (for example Akoma Ntoso) can be added by Profile Packs without touching the generic one.
 */
export interface ReferenceExtractor {
  readonly id: string;
  extract(input: ReferenceExtractorInput): ExtractReferencesResult;
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 0x0a) {
      starts.push(i + 1);
    } else if (c === 0x0d) {
      if (text.charCodeAt(i + 1) === 0x0a) {
        i += 1;
      }
      starts.push(i + 1);
    }
  }
  return starts;
}

function rangeAt(text: string, lineStarts: readonly number[], offset: number): SourceRange {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] as number) <= clamped) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return { line: lo + 1, column: clamped - (lineStarts[lo] as number) + 1, offset: clamped };
}

const PSEUDO_ATTR_RE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parsePseudoAttributes(body: string): Map<string, string> {
  const attrs = new Map<string, string>();
  PSEUDO_ATTR_RE.lastIndex = 0;
  let m = PSEUDO_ATTR_RE.exec(body);
  while (m !== null) {
    const name = m[1] as string;
    if (!attrs.has(name)) {
      attrs.set(name, m[2] ?? m[3] ?? '');
    }
    m = PSEUDO_ATTR_RE.exec(body);
  }
  return attrs;
}

function natureFromSchemaTypeNamespace(schemaTypeNs: string | undefined): ResourceNature {
  if (schemaTypeNs === SCHEMATRON_NAMESPACE) {
    return 'schematron';
  }
  if (schemaTypeNs === XSD_NAMESPACE) {
    return 'xsd';
  }
  return 'other';
}

interface DoctypeIds {
  readonly publicId?: string;
  readonly systemId?: string;
}

const DOCTYPE_EXTERNAL_RE =
  /^\s*[^\s[>]+\s+(?:SYSTEM\s+(?:"([^"]*)"|'([^']*)')|PUBLIC\s+(?:"([^"]*)"|'([^']*)')\s+(?:"([^"]*)"|'([^']*)'))/;

/**
 * Parses the external identifier of a DOCTYPE declaration (XML 1.0 production [75]).
 * Returns `undefined` when there is no external subset.
 */
function parseDoctypeExternalId(content: string): DoctypeIds | undefined | 'malformed' {
  const bracket = content.indexOf('[');
  const header = bracket >= 0 ? content.slice(0, bracket) : content;
  if (!/\b(?:SYSTEM|PUBLIC)\b/.test(header)) {
    return undefined;
  }
  const m = DOCTYPE_EXTERNAL_RE.exec(header);
  if (m === null) {
    return 'malformed';
  }
  if (m[1] !== undefined || m[2] !== undefined) {
    return { systemId: m[1] ?? m[2] ?? '' };
  }
  return { publicId: m[3] ?? m[4] ?? '', systemId: m[5] ?? m[6] ?? '' };
}

function getAttr(tag: SaxesTagNS, namespace: string, local: string): string | undefined {
  for (const attr of Object.values(tag.attributes)) {
    if (attr.uri === namespace && attr.local === local) {
      return attr.value;
    }
  }
  return undefined;
}

/** Unprefixed attributes live in no namespace (`uri === ''`). */
function getPlainAttr(tag: SaxesTagNS, local: string): string | undefined {
  return getAttr(tag, '', local);
}

/** XSLT attributes whose XPath expressions can call `document()`. */
const XSLT_XPATH_ATTRIBUTES = ['select', 'test', 'match', 'use', 'value', 'group-by'] as const;

/** A `document()` call whose first argument is a bare string literal (static, so bundle-able). */
const DOCUMENT_CALL_RE = /(?<![\w.:-])document\s*\(\s*(?:'([^']*)'|"([^"]*)")\s*[,)]/g;

/**
 * Extracts the string-literal first arguments of `document()` calls in an XPath expression.
 * Computed arguments cannot be known before the run and are not extracted (`ADR-0019`).
 */
export function extractDocumentLiterals(expression: string): string[] {
  const out: string[] = [];
  DOCUMENT_CALL_RE.lastIndex = 0;
  let m = DOCUMENT_CALL_RE.exec(expression);
  while (m !== null) {
    const literal = (m[1] ?? m[2] ?? '').trim();
    // `document('')` denotes the stylesheet itself, which is always available.
    if (literal.length > 0) {
      out.push(literal);
    }
    m = DOCUMENT_CALL_RE.exec(expression);
  }
  return out;
}

function splitTokens(value: string): string[] {
  return value.split(/[\t\n\r ]+/).filter((t) => t.length > 0);
}

/**
 * Creates the generic extractor covering `DOCTYPE`, `xml-model`, `xsi:schemaLocation`,
 * `xsi:noNamespaceSchemaLocation`, `xs:import` / `xs:include` / `xs:redefine`,
 * `xsl:import` / `xsl:include`, literal `document('…')` arguments in XSLT expressions
 * (`xsl-document`, `ADR-0019`), and `sch:include` (`ADR-0009` §7).
 *
 * Elements and attributes are recognized by namespace URI, never by prefix. The document is
 * parsed with `saxes`; external DTD subsets and entities are never fetched or expanded
 * (`AGENTS.md` §4.2-5, §4.2-12): a DOCTYPE `SYSTEM` / `PUBLIC` identifier is only reported as a
 * declared reference. `xml:base` is not applied (documented limitation of this extractor).
 */
export function createGenericReferenceExtractor(): ReferenceExtractor {
  return {
    id: 'generic',
    extract(input: ReferenceExtractorInput): ExtractReferencesResult {
      const { text } = input;
      const documentUri = input.documentUri ?? '';
      const lineStarts = buildLineStarts(text);
      const references: DeclaredReference[] = [];
      const diagnostics: Diagnostic[] = [];
      const parser = new SaxesParser({ xmlns: true, position: true });
      let halted = false;
      let ok = true;

      const startOf = (marker: string): SourceRange => {
        const end = Math.min(parser.position, text.length);
        const found = text.lastIndexOf(marker, Math.max(0, end - 1));
        return rangeAt(text, lineStarts, found >= 0 ? found : end);
      };

      const add = (ref: DeclaredReference): void => {
        if (ref.ref.trim().length === 0) {
          diagnostics.push({
            severity: 'warning',
            code: 'REFERENCE_EMPTY',
            messageKey: REFERENCE_DIAGNOSTIC_KEYS.EMPTY_REFERENCE,
            params: { kind: ref.kind, documentUri },
            range: ref.range,
            source: 'resolver',
          });
          return;
        }
        references.push(ref);
      };

      parser.on('doctype', (content) => {
        if (halted) {
          return;
        }
        const ids = parseDoctypeExternalId(content);
        const range = startOf('<!DOCTYPE');
        if (ids === 'malformed') {
          diagnostics.push({
            severity: 'warning',
            code: 'REFERENCE_DOCTYPE_UNPARSED',
            messageKey: REFERENCE_DIAGNOSTIC_KEYS.DOCTYPE_UNPARSED,
            params: { documentUri },
            range,
            source: 'resolver',
          });
          return;
        }
        if (ids === undefined) {
          return;
        }
        diagnostics.push({
          severity: 'info',
          code: 'REFERENCE_EXTERNAL_ENTITIES_NOT_FETCHED',
          messageKey: REFERENCE_DIAGNOSTIC_KEYS.EXTERNAL_ENTITIES_NOT_FETCHED,
          params: { documentUri },
          range,
          source: 'resolver',
        });
        add({
          kind: 'doctype',
          nature: 'dtd',
          ref: ids.systemId ?? '',
          ...(ids.publicId !== undefined ? { publicId: ids.publicId } : {}),
          range,
        });
      });

      parser.on('processinginstruction', (pi) => {
        if (halted || pi.target !== 'xml-model') {
          return;
        }
        const attrs = parsePseudoAttributes(pi.body);
        const href = attrs.get('href');
        if (href === undefined) {
          return;
        }
        const schemaNs = attrs.get('schematypens');
        add({
          kind: 'xml-model',
          nature: natureFromSchemaTypeNamespace(schemaNs),
          ref: href,
          ...(schemaNs !== undefined ? { namespace: schemaNs } : {}),
          range: startOf('<?xml-model'),
        });
      });

      parser.on('opentag', (tag) => {
        if (halted) {
          return;
        }
        const range = startOf('<');

        const schemaLocation = getAttr(tag, XSI_NAMESPACE, 'schemaLocation');
        if (schemaLocation !== undefined) {
          const tokens = splitTokens(schemaLocation);
          if (tokens.length % 2 !== 0) {
            diagnostics.push({
              severity: 'warning',
              code: 'REFERENCE_ODD_SCHEMA_LOCATION',
              messageKey: REFERENCE_DIAGNOSTIC_KEYS.ODD_SCHEMA_LOCATION,
              params: { tokenCount: tokens.length, documentUri },
              range,
              source: 'resolver',
            });
          }
          for (let i = 0; i + 1 < tokens.length; i += 2) {
            add({
              kind: 'xsi-schemaLocation',
              nature: 'xsd',
              ref: tokens[i + 1] as string,
              namespace: tokens[i] as string,
              range,
            });
          }
        }
        const noNsLocation = getAttr(tag, XSI_NAMESPACE, 'noNamespaceSchemaLocation');
        if (noNsLocation !== undefined) {
          add({
            kind: 'xsi-noNamespaceSchemaLocation',
            nature: 'xsd',
            ref: noNsLocation.trim(),
            range,
          });
        }

        if (tag.uri === XSLT_NAMESPACE) {
          for (const attrName of XSLT_XPATH_ATTRIBUTES) {
            const expr = getPlainAttr(tag, attrName);
            if (expr === undefined || !expr.includes('document')) {
              continue;
            }
            for (const literal of extractDocumentLiterals(expr)) {
              add({ kind: 'xsl-document', nature: 'xml', ref: literal, range });
            }
          }
        }

        if (tag.uri === XSD_NAMESPACE) {
          const kind =
            tag.local === 'import'
              ? 'xs-import'
              : tag.local === 'include'
                ? 'xs-include'
                : tag.local === 'redefine'
                  ? 'xs-redefine'
                  : undefined;
          if (kind !== undefined) {
            const loc = getPlainAttr(tag, 'schemaLocation');
            // `xs:import` without `schemaLocation` is a namespace-only hint: nothing to load.
            if (loc !== undefined) {
              const ns = getPlainAttr(tag, 'namespace');
              add({
                kind,
                nature: 'xsd',
                ref: loc.trim(),
                ...(ns !== undefined ? { namespace: ns } : {}),
                range,
              });
            }
          }
        } else if (
          tag.uri === XSLT_NAMESPACE &&
          (tag.local === 'import' || tag.local === 'include')
        ) {
          const href = getPlainAttr(tag, 'href');
          if (href !== undefined) {
            add({
              kind: tag.local === 'import' ? 'xsl-import' : 'xsl-include',
              nature: 'xslt',
              ref: href.trim(),
              range,
            });
          }
        } else if (tag.uri === SCHEMATRON_NAMESPACE && tag.local === 'include') {
          const href = getPlainAttr(tag, 'href');
          if (href !== undefined) {
            add({ kind: 'sch-include', nature: 'schematron', ref: href.trim(), range });
          }
        }
      });

      const onFailure = (message: string): void => {
        if (halted) {
          return;
        }
        halted = true;
        ok = false;
        const end = Math.min(parser.position, text.length);
        diagnostics.push({
          severity: 'error',
          code: 'REFERENCE_XML_ERROR',
          messageKey: REFERENCE_DIAGNOSTIC_KEYS.XML_ERROR,
          params: { detail: message, documentUri },
          range: rangeAt(text, lineStarts, end),
          source: 'parser',
        });
      };

      parser.on('error', (err) => onFailure(err.message));
      try {
        parser.write(text).close();
      } catch (err: unknown) {
        onFailure(err instanceof Error ? err.message : String(err));
      }

      return { ok, references, diagnostics };
    },
  };
}
