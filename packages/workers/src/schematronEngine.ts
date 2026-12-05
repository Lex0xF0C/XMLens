/**
 * Schematron validation adapter over the pure `@xmlens/core` interpreter. It reads only the supplied
 * bytes and never touches storage or the network. Diagnostics that originate from the schema (not the
 * instance) carry schema coordinates, so their `range`/`xpath` are dropped here to keep the editor's
 * click-to-jump limited to instance positions.
 */
import {
  expandSchematronIncludes,
  parseSchematron,
  serializeSvrl,
  SCHEMATRON_DIAGNOSTIC_KEYS,
  toSchematronDiagnostics,
  validateSchematron,
  type Diagnostic,
  type SchematronEngineDiagnostic,
} from '@xmlens/core';
import type { ResourceBundle } from '@xmlens/project';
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

/** Expands `sch:include` through the bundle's dependency edges; only bundled targets are read. */
function expandFromBundle(bundle: ResourceBundle, rootText: string) {
  const decoder = new TextDecoder('utf-8');
  return expandSchematronIncludes(rootText, bundle.rootUri, (href, fromKey) => {
    const edge = bundle.edges.find((e) => e.from === fromKey && e.ref === href);
    const bytes = edge === undefined ? undefined : bundle.entries.get(edge.to);
    return edge === undefined || bytes === undefined
      ? undefined
      : { key: edge.to, text: decoder.decode(bytes) };
  });
}

export function validateWithSchematron(
  schema: Uint8Array | ResourceBundle,
  instance: Uint8Array,
  phase?: string,
): SchematronValidationOutput {
  const decoder = new TextDecoder('utf-8');
  const instanceText = decoder.decode(instance);
  let schemaText: string;
  let includeDiagnostics: readonly SchematronEngineDiagnostic[] = [];
  if (schema instanceof Uint8Array) {
    schemaText = decoder.decode(schema);
  } else {
    const rootBytes = schema.entries.get(schema.rootUri);
    if (rootBytes === undefined) {
      return schemaProblem([
        {
          severity: 'error',
          code: 'SCHEMATRON_SCHEMA_MISSING',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail: `Schema ${schema.rootUri} is not available` },
          detail: `Schema ${schema.rootUri} is not available`,
        },
      ]);
    }
    const expanded = expandFromBundle(schema, decoder.decode(rootBytes));
    schemaText = expanded.text;
    includeDiagnostics = expanded.diagnostics;
  }

  const parsed = parseSchematron(schemaText);
  if (!parsed.ok) {
    return schemaProblem([...includeDiagnostics, ...parsed.diagnostics]);
  }
  const result = validateSchematron(
    parsed.schema,
    instanceText,
    phase !== undefined && phase !== '' ? { phase } : undefined,
  );
  const diagnostics = stripSchemaPositions([
    ...toSchematronDiagnostics({
      ...result,
      diagnostics: [...includeDiagnostics, ...result.diagnostics],
    }),
  ]);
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
  const svrl = serializeSvrl(
    result,
    parsed.schema.title !== undefined ? { title: parsed.schema.title } : {},
  );
  return {
    outcome: hasLimit ? 'limit' : result.valid ? 'valid' : 'invalid',
    diagnostics,
    fired: result.fired,
    ...(svrl !== undefined ? { svrl } : {}),
  };
}
