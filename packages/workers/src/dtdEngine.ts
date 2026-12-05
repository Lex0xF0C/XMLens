/**
 * DTD validation adapter over `libxml2-wasm`. Pure and Node-testable: it reads only the supplied
 * DTD bytes (or the root entry of a prebuilt `ResourceBundle`, `ADR-0009`) and never touches storage
 * or the network. The WASM module is imported lazily so it stays out of every chunk except the DTD
 * worker.
 *
 * Instance DOCTYPE policy: instances are parsed with `XML_PARSE_NOENT | XML_PARSE_NO_XXE` (without
 * `XML_PARSE_DTDLOAD` or `XML_PARSE_DTDVALID`) and validated strictly against the user-supplied DTD.
 * External DTD references and external entities are never fetched or expanded, bounded internal
 * entities are safely expanded under libxml2's amplification limit, and conflicting element/attlist
 * declarations inside an instance's internal subset are ignored by `DtdValidator`.
 */
import { DTD_DIAGNOSTIC_KEYS, type Diagnostic, type SourceRange } from '@xmlens/core';
import type { ResourceBundle } from '@xmlens/project';
import type { DtdValidationResult } from './dtdProtocol';

export { DTD_DIAGNOSTIC_KEYS };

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

function computeLineStarts(text: string): number[] {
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
      code: 'DTD_UNRESOLVED_REFERENCE',
      messageKey: DTD_DIAGNOSTIC_KEYS.UNRESOLVED_REFERENCE,
      params: { documentUri: item.from, ref: item.ref, reason: item.reason },
      source: 'resolver',
    });
  }
  return out;
}

/**
 * Validates `instance` (UTF-8 bytes) against `dtd` (raw UTF-8 bytes or a `ResourceBundle` rooted
 * at the DTD file). Never accesses the network, storage, or external entities (`AGENTS.md` §4.2).
 */
export async function validateAgainstDtd(
  dtd: Uint8Array | ResourceBundle,
  instance: Uint8Array,
  instanceUri: string,
  dtdUri?: string,
): Promise<DtdValidationResult> {
  const isBytes = dtd instanceof Uint8Array;
  const diagnostics: Diagnostic[] = isBytes ? [] : bundleDiagnostics(dtd);
  const dtdLabel = isBytes ? (dtdUri ?? 'dtd') : dtd.rootUri;
  const dtdBytes = isBytes ? dtd : dtd.entries.get(dtd.rootUri);
  if (dtdBytes === undefined) {
    return {
      outcome: 'dtd-error',
      diagnostics: [
        ...diagnostics,
        {
          severity: 'error',
          code: 'DTD_MISSING',
          messageKey: DTD_DIAGNOSTIC_KEYS.DTD_MISSING,
          params: { rootUri: dtdLabel },
          source: 'dtd',
        },
      ],
    };
  }

  const lib = await import('libxml2-wasm');
  const parseOption = lib.ParseOption.XML_PARSE_NOENT | lib.ParseOption.XML_PARSE_NO_XXE;
  // Register an empty input provider so no external DTD or parameter entity can ever be resolved.
  lib.xmlRegisterInputProvider(new lib.XmlBufferInputProvider({}));

  let dtdDoc: InstanceType<typeof lib.XmlDtd> | undefined;
  let validator: InstanceType<typeof lib.DtdValidator> | undefined;
  let instanceDoc: InstanceType<typeof lib.XmlDocument> | undefined;
  try {
    try {
      dtdDoc = lib.XmlDtd.fromBuffer(dtdBytes);
      validator = new lib.DtdValidator(dtdDoc);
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
              messageKey: DTD_DIAGNOSTIC_KEYS.ENGINE_ERROR,
              params: { detail: error instanceof Error ? error.message : String(error) },
              source: 'dtd',
            },
          ],
        };
      }
      const items: Diagnostic[] = details.map((d) => ({
        severity: 'error',
        code: 'DTD_ERROR',
        messageKey: DTD_DIAGNOSTIC_KEYS.DTD_ERROR,
        params: { detail: text(d.message), file: text(d.file) || dtdLabel },
        source: 'dtd',
      }));
      return { outcome: 'dtd-error', diagnostics: [...diagnostics, ...items] };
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
            code: 'DTD_VALID',
            messageKey: DTD_DIAGNOSTIC_KEYS.VALID,
            source: 'dtd',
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
              messageKey: DTD_DIAGNOSTIC_KEYS.ENGINE_ERROR,
              params: { detail: error instanceof Error ? error.message : String(error) },
              source: 'dtd',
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
          code: parseFailed ? 'DTD_INSTANCE_NOT_WELL_FORMED' : 'DTD_VALIDATION_ERROR',
          messageKey: parseFailed
            ? DTD_DIAGNOSTIC_KEYS.INSTANCE_NOT_WELL_FORMED
            : DTD_DIAGNOSTIC_KEYS.VALIDATION_ERROR,
          params: { detail: text(d.message) },
          ...(range !== undefined ? { range } : {}),
          ...(xpath.length > 0 ? { xpath } : {}),
          source: 'dtd',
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
    dtdDoc?.dispose();
    lib.xmlCleanupInputProvider();
  }
}
