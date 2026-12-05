import { DTD_DIAGNOSTIC_KEYS, type Diagnostic } from '@xmlens/core';
import { BUNDLE_HARD_LIMITS, normalizeProjectPath } from '@xmlens/project';
import type { DtdCallResult, DtdOutcome } from '@xmlens/workers';
import type { ValidationMessageKey } from '../validationView';
import { schematronSummaryKey, type SchematronRunOutcome } from '../schematron/schematronSummary';
import { xsdSummaryKey, type XsdRunOutcome } from '../xsd/xsdSummary';

/** Outcome of the last DTD run on a tab (`timeout` is added by the app when the worker stops). */
export type DtdRunOutcome = DtdOutcome | 'timeout';

export interface DtdTabResult {
  readonly outcome: DtdRunOutcome;
  readonly diagnostics: readonly Diagnostic[];
}

export interface SelectedDtdFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Largest single selected DTD file accepted (matches the project bundle hard limit). */
export const DTD_MAX_FILE_BYTES = BUNDLE_HARD_LIMITS.maxBytesPerFile;

const DTD_NAME = /\.dtd$/i;

export function isDtdPath(path: string): boolean {
  return DTD_NAME.test(path);
}

/** Filters and lexicographically sorts `.dtd` file paths within a Project. */
export function listProjectDtdPaths(paths: readonly string[]): string[] {
  return paths.filter(isDtdPath).sort();
}

/** Keeps the current Project DTD selection when still available, otherwise picks the first. */
export function resolveSelectedProjectDtdPath(
  current: string | null,
  available: readonly string[],
): string | null {
  if (current !== null && available.includes(current)) {
    return current;
  }
  return available[0] ?? null;
}

/** Validates and normalizes a user-selected DTD file name to a safe relative path. */
export function normalizeDtdFileName(rawName: string): string | null {
  const normalized = normalizeProjectPath(rawName);
  return normalized.ok ? normalized.path : null;
}

export function dtdSummaryKey(outcome: DtdRunOutcome): ValidationMessageKey {
  switch (outcome) {
    case 'valid':
      return 'dtd.result.valid';
    case 'invalid':
      return 'dtd.result.invalid';
    case 'dtd-error':
      return 'dtd.result.dtdError';
    case 'instance-error':
      return 'dtd.result.instanceError';
    case 'timeout':
      return 'dtd.result.timeout';
    case 'engine-error':
      return 'dtd.result.engineError';
  }
}

/** Maps a worker call result into a tab-storable DTD result (`null` when cancelled). */
export function mapDtdCallResult(call: DtdCallResult): DtdTabResult | null {
  switch (call.status) {
    case 'cancelled':
      return null;
    case 'ok':
      return { outcome: call.result.outcome, diagnostics: call.result.diagnostics };
    case 'timeout':
      return {
        outcome: 'timeout',
        diagnostics: [
          {
            severity: 'error',
            code: 'DTD_TIMEOUT',
            messageKey: 'diagnostics.dtd.timeout',
            source: 'dtd',
          },
        ],
      };
    case 'error':
      return {
        outcome: 'engine-error',
        diagnostics: [
          {
            severity: 'error',
            code: 'VALIDATION_ENGINE_ERROR',
            messageKey: DTD_DIAGNOSTIC_KEYS.ENGINE_ERROR,
            params: { detail: call.message },
            source: 'dtd',
          },
        ],
      };
  }
}

export interface ExtraValidationSummaryInput<TOutcome extends string> {
  readonly outcome: TOutcome;
  readonly diagnostics: readonly Diagnostic[];
}

export interface CombinedValidationExtras {
  readonly extraSummaryKeys: readonly ValidationMessageKey[];
  readonly allValid: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Combines base well-formedness diagnostics with optional per-tab XSD and DTD results
 * without mutating any input arrays.
 */
export function combineValidationExtras(
  baseDiagnostics: readonly Diagnostic[],
  xsdResult: ExtraValidationSummaryInput<XsdRunOutcome> | undefined,
  dtdResult: ExtraValidationSummaryInput<DtdRunOutcome> | undefined,
  schematronResult?: ExtraValidationSummaryInput<SchematronRunOutcome>,
): CombinedValidationExtras {
  const extraSummaryKeys: ValidationMessageKey[] = [];
  if (xsdResult !== undefined) {
    extraSummaryKeys.push(xsdSummaryKey(xsdResult.outcome));
  }
  if (dtdResult !== undefined) {
    extraSummaryKeys.push(dtdSummaryKey(dtdResult.outcome));
  }
  if (schematronResult !== undefined) {
    extraSummaryKeys.push(schematronSummaryKey(schematronResult.outcome));
  }
  const allValid =
    (xsdResult === undefined || xsdResult.outcome === 'valid') &&
    (dtdResult === undefined || dtdResult.outcome === 'valid') &&
    (schematronResult === undefined || schematronResult.outcome === 'valid');
  const diagnostics: Diagnostic[] = [...baseDiagnostics];
  if (xsdResult !== undefined) {
    diagnostics.push(...xsdResult.diagnostics);
  }
  if (dtdResult !== undefined) {
    diagnostics.push(...dtdResult.diagnostics);
  }
  if (schematronResult !== undefined) {
    diagnostics.push(...schematronResult.diagnostics);
  }
  return { extraSummaryKeys, allValid, diagnostics };
}
