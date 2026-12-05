/**
 * Schematron validation adapter over the pure `@xmlens/core` interpreter. It reads only the supplied
 * bytes and never touches storage or the network. Diagnostics that originate from the schema (not the
 * instance) carry schema coordinates, so their `range`/`xpath` are dropped here to keep the editor's
 * click-to-jump limited to instance positions.
 */
import {
  parseSchematron,
  SCHEMATRON_DIAGNOSTIC_KEYS,
  toSchematronDiagnostics,
  validateSchematron,
  type Diagnostic,
  type SchematronEngineDiagnostic,
} from '@xmlens/core';
import type { SchematronValidationOutput } from './schematronProtocol';

const INSTANCE_POSITIONED: ReadonlySet<string> = new Set([
  SCHEMATRON_DIAGNOSTIC_KEYS.FAILED_ASSERT,
  SCHEMATRON_DIAGNOSTIC_KEYS.SUCCESSFUL_REPORT,
  SCHEMATRON_DIAGNOSTIC_KEYS.INSTANCE_NOT_WELL_FORMED,
]);

function stripSchemaPositions(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return diagnostics.map((d) => {
    if (INSTANCE_POSITIONED.has(d.messageKey)) {
      return d;
    }
    return {
      severity: d.severity,
      code: d.code,
      messageKey: d.messageKey,
      ...(d.params !== undefined ? { params: d.params } : {}),
      source: d.source,
    };
  });
}

function schemaProblem(
  diagnostics: readonly SchematronEngineDiagnostic[],
): SchematronValidationOutput {
  const converted = toSchematronDiagnostics({
    ok: false,
    reason: 'invalid-schema',
    diagnostics,
    fired: 0,
    firedRules: [],
    findings: [],
    ops: 0,
  });
  return { outcome: 'schema-error', diagnostics: stripSchemaPositions(converted), fired: 0 };
}

export function validateWithSchematron(
  schema: Uint8Array,
  instance: Uint8Array,
  phase?: string,
): SchematronValidationOutput {
  const schemaText = new TextDecoder('utf-8').decode(schema);
  const instanceText = new TextDecoder('utf-8').decode(instance);

  const parsed = parseSchematron(schemaText);
  if (!parsed.ok) {
    return schemaProblem(parsed.diagnostics);
  }
  const result = validateSchematron(
    parsed.schema,
    instanceText,
    phase !== undefined && phase !== '' ? { phase } : undefined,
  );
  const diagnostics = stripSchemaPositions(toSchematronDiagnostics(result));
  if (!result.ok) {
    const outcome =
      result.reason === 'empty-document' || result.reason === 'not-well-formed'
        ? 'instance-error'
        : result.reason === 'limit'
          ? 'limit'
          : 'schema-error';
    return { outcome, diagnostics, fired: 0 };
  }
  const hasLimit = result.diagnostics.some(
    (d) => d.messageKey === SCHEMATRON_DIAGNOSTIC_KEYS.LIMIT_REACHED,
  );
  return {
    outcome: hasLimit ? 'limit' : result.valid ? 'valid' : 'invalid',
    diagnostics,
    fired: result.fired,
  };
}
