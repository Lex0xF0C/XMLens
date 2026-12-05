/**
 * XSD 1.0 validation adapter over `libxml2-wasm` (`ADR-0018`). Pure and Node-testable: it reads
 * only from a prebuilt `ResourceBundle` (`ADR-0009`) and never touches storage or the network.
 * The WASM module is imported lazily so it stays out of every chunk except the XSD worker.
 */
import type { Diagnostic, SourceRange } from '@xmlens/core';
import {
  findNonAsciiSchemaReferences,
  toEngineFileMap,
  type ResourceBundle,
} from '@xmlens/project';
import type { XsdValidationResult } from './xsdProtocol';

export const XSD_DIAGNOSTIC_KEYS = {
  VALID: 'diagnostics.xsd.valid',
  VALIDATION_ERROR: 'diagnostics.xsd.validationError',
  SCHEMA_ERROR: 'diagnostics.xsd.schemaError',
  INSTANCE_NOT_WELL_FORMED: 'diagnostics.xsd.instanceNotWellFormed',
  ENGINE_ERROR: 'diagnostics.xsd.engineError',
  UNRESOLVED_REFERENCE: 'diagnostics.xsd.unresolvedReference',
  SCHEMA_MISSING: 'diagnostics.xsd.schemaMissing',
} as const;

interface ErrorDetailLike {
  readonly message?: unknown;
  readonly file?: unknown;
  readonly level?: unknown;
  readonly line?: unknown;
  readonly col?: unknown;
  readonly xpath?: unknown;
}

function detailsOf(error: unknown): readonly ErrorDetailLike[] | undefined {
  const details = (error as { details?: unknown } | null)?.details;
  return Array.isArray(details) ? (details as ErrorDetailLike[]) : undefined;
}

/** UTF-16 offsets of each line start, splitting like the editor (`\r\n`, `\r`, `\n`). */
export function computeLineStarts(text: string): number[] {
  const starts = [0];
  const re = /\r\n|\r|\n/g;
  let match = re.exec(text);
  while (match !== null) {
    starts.push(match.index + match[0].length);
    match = re.exec(text);
  }
  return starts;
}

function rangeFor(
  lineStarts: readonly number[],
  line: unknown,
  col: unknown,
): SourceRange | undefined {
  if (typeof line !== 'number' || !Number.isFinite(line) || line < 1) {
    return undefined;
  }
  const start = lineStarts[Math.min(line, lineStarts.length) - 1] ?? 0;
  const column = typeof col === 'number' && Number.isFinite(col) && col > 0 ? Math.floor(col) : 1;
  return { line: Math.floor(line), column, offset: start + (column - 1) };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function bundleDiagnostics(bundle: ResourceBundle): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const item of bundle.unresolved) {
    out.push({
      severity: 'warning',
      code: 'XSD_UNRESOLVED_REFERENCE',
      messageKey: XSD_DIAGNOSTIC_KEYS.UNRESOLVED_REFERENCE,
      params: { documentUri: item.from, ref: item.ref, reason: item.reason },
      source: 'resolver',
    });
  }
  out.push(...findNonAsciiSchemaReferences(bundle));
  return out;
}

/**
 * Validates `instance` against the schema rooted at `bundle.rootUri`.
 * Safety (`AGENTS.md` 4.2): `XML_PARSE_NOENT | XML_PARSE_NO_XXE` for every parse, input provider
 * registered only for this call and always cleaned up, documents and validator always disposed.
 */
export async function validateAgainstXsd(
  bundle: ResourceBundle,
  instance: Uint8Array,
  instanceUri: string,
): Promise<XsdValidationResult> {
  const diagnostics: Diagnostic[] = bundleDiagnostics(bundle);
  const rootBytes = bundle.entries.get(bundle.rootUri);
  if (rootBytes === undefined) {
    return {
      outcome: 'schema-error',
      diagnostics: [
        ...diagnostics,
        {
          severity: 'error',
          code: 'XSD_SCHEMA_MISSING',
          messageKey: XSD_DIAGNOSTIC_KEYS.SCHEMA_MISSING,
          params: { rootUri: bundle.rootUri },
          source: 'xsd',
        },
      ],
    };
  }

  const lib = await import('libxml2-wasm');
  const parseOption = lib.ParseOption.XML_PARSE_NOENT | lib.ParseOption.XML_PARSE_NO_XXE;
  const files: Record<string, Uint8Array> = {};
  for (const [uri, bytes] of toEngineFileMap(bundle)) {
    files[uri] = bytes;
  }
  lib.xmlRegisterInputProvider(new lib.XmlBufferInputProvider(files));

  let schemaDoc: InstanceType<typeof lib.XmlDocument> | undefined;
  let validator: InstanceType<typeof lib.XsdValidator> | undefined;
  let instanceDoc: InstanceType<typeof lib.XmlDocument> | undefined;
  try {
    try {
      schemaDoc = lib.XmlDocument.fromBuffer(rootBytes, {
        url: bundle.rootUri,
        option: parseOption,
      });
      validator = lib.XsdValidator.fromDoc(schemaDoc);
    } catch (error) {
      const details = detailsOf(error);
      const items: Diagnostic[] = (details ?? [{ message: String(error) }]).map((d) => ({
        severity: 'error',
        code: 'XSD_SCHEMA_ERROR',
        messageKey: XSD_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail: text(d.message), file: text(d.file) },
        source: 'xsd',
      }));
      return { outcome: 'schema-error', diagnostics: [...diagnostics, ...items] };
    }

    const instanceText = new TextDecoder('utf-8').decode(instance);
    const lineStarts = computeLineStarts(instanceText);
    try {
      // The editor text is always handed over as UTF-8, whatever the XML declaration says.
      instanceDoc = lib.XmlDocument.fromBuffer(instance, {
        url: instanceUri,
        encoding: 'UTF-8',
        option: parseOption,
      });
      validator.validate(instanceDoc);
      return {
        outcome: 'valid',
        diagnostics: [
          ...diagnostics,
          {
            severity: 'info',
            code: 'XSD_VALID',
            messageKey: XSD_DIAGNOSTIC_KEYS.VALID,
            source: 'xsd',
          },
        ],
      };
    } catch (error) {
      const details = detailsOf(error);
      if (details === undefined) {
        return {
          outcome: 'engine-error',
          diagnostics: [
            ...diagnostics,
            {
              severity: 'error',
              code: 'VALIDATION_ENGINE_ERROR',
              messageKey: XSD_DIAGNOSTIC_KEYS.ENGINE_ERROR,
              params: { detail: error instanceof Error ? error.message : String(error) },
              source: 'xsd',
            },
          ],
        };
      }
      const parseFailed = instanceDoc === undefined;
      const items: Diagnostic[] = details.map((d) => {
        const range = rangeFor(lineStarts, d.line, d.col);
        const xpath = text(d.xpath);
        return {
          severity: d.level === 1 ? 'warning' : 'error',
          code: parseFailed ? 'XSD_INSTANCE_NOT_WELL_FORMED' : 'XSD_VALIDATION_ERROR',
          messageKey: parseFailed
            ? XSD_DIAGNOSTIC_KEYS.INSTANCE_NOT_WELL_FORMED
            : XSD_DIAGNOSTIC_KEYS.VALIDATION_ERROR,
          params: { detail: text(d.message) },
          ...(range !== undefined ? { range } : {}),
          ...(xpath.length > 0 ? { xpath } : {}),
          source: 'xsd',
        };
      });
      return {
        outcome: parseFailed ? 'instance-error' : 'invalid',
        diagnostics: [...diagnostics, ...items],
      };
    }
  } finally {
    instanceDoc?.dispose();
    validator?.dispose();
    schemaDoc?.dispose();
    lib.xmlCleanupInputProvider();
  }
}
