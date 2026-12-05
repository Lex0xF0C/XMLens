import type { Diagnostic } from '@xmlens/core';
import { parseSchematron } from '@xmlens/core';
import { BUNDLE_HARD_LIMITS, normalizeProjectPath } from '@xmlens/project';
import type { SchematronCallResult, SchematronOutcome } from '@xmlens/workers';
import type { ValidationMessageKey } from '../validationView';

/** Outcome of the last Schematron run on a tab (`timeout` is added when the worker is stopped). */
export type SchematronRunOutcome = SchematronOutcome | 'timeout';

export interface SchematronTabResult {
  readonly outcome: SchematronRunOutcome;
  readonly diagnostics: readonly Diagnostic[];
  readonly fired: number;
  /** SVRL report text from the last run, when validation ran. */
  readonly svrl?: string;
  /** Phase used for the run (`''` for the schema default). */
  readonly phase: string;
}

export interface SelectedSchematronFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Largest single selected schema file accepted (matches the project bundle hard limit). */
export const SCHEMATRON_MAX_FILE_BYTES = BUNDLE_HARD_LIMITS.maxBytesPerFile;

const SCHEMATRON_NAME = /\.(sch|schematron)$/i;

export function isSchematronPath(path: string): boolean {
  return SCHEMATRON_NAME.test(path);
}

/** Filters and lexicographically sorts Schematron (`.sch`, `.schematron`) paths within a Project. */
export function listProjectSchematronPaths(paths: readonly string[]): string[] {
  return paths.filter(isSchematronPath).sort();
}

/** Keeps the current Project selection when still available, otherwise picks the first. */
export function resolveSelectedProjectSchematronPath(
  current: string | null,
  available: readonly string[],
): string | null {
  if (current !== null && available.includes(current)) {
    return current;
  }
  return available[0] ?? null;
}

/** Validates and normalizes a user-selected schema file name to a safe relative path. */
export function normalizeSchematronFileName(rawName: string): string | null {
  const normalized = normalizeProjectPath(rawName);
  return normalized.ok ? normalized.path : null;
}

/** Sentinel option value meaning "use the schema's default phase". */
export const SCHEMATRON_DEFAULT_PHASE = '';

export interface SchematronPhaseChoices {
  /** Phase IDs declared by the schema, in document order. */
  readonly phases: readonly string[];
  /** The schema's own default phase, when declared. */
  readonly defaultPhase: string | null;
}

/**
 * Lists the phases a schema declares so the dialog can offer a phase choice. Returns `null` when the
 * schema cannot be parsed (the run itself will then report the schema error).
 */
export function readSchematronPhases(schemaBytes: Uint8Array): SchematronPhaseChoices | null {
  const parsed = parseSchematron(new TextDecoder('utf-8').decode(schemaBytes));
  if (!parsed.ok) {
    return null;
  }
  return {
    phases: [...parsed.schema.phases.keys()],
    defaultPhase: parsed.schema.defaultPhase ?? null,
  };
}

/** Keeps the current phase when the schema still declares it, otherwise falls back to the default. */
export function resolveSelectedPhase(
  current: string,
  choices: SchematronPhaseChoices | null,
): string {
  return choices !== null && choices.phases.includes(current) ? current : SCHEMATRON_DEFAULT_PHASE;
}

export function schematronSummaryKey(outcome: SchematronRunOutcome): ValidationMessageKey {
  switch (outcome) {
    case 'valid':
      return 'schematron.result.valid';
    case 'invalid':
      return 'schematron.result.invalid';
    case 'schema-error':
      return 'schematron.result.schemaError';
    case 'instance-error':
      return 'schematron.result.instanceError';
    case 'limit':
      return 'schematron.result.limit';
    case 'timeout':
      return 'schematron.result.timeout';
    case 'engine-error':
      return 'schematron.result.engineError';
  }
}

/** Maps a worker call result into a tab-storable result (`null` when cancelled). */
export function mapSchematronCallResult(
  call: SchematronCallResult,
  phase: string,
): SchematronTabResult | null {
  switch (call.status) {
    case 'cancelled':
      return null;
    case 'ok':
      return {
        outcome: call.result.outcome,
        diagnostics: call.result.diagnostics,
        fired: call.result.fired,
        ...(call.result.svrl !== undefined ? { svrl: call.result.svrl } : {}),
        phase,
      };
    case 'timeout':
      return {
        outcome: 'timeout',
        fired: 0,
        phase,
        diagnostics: [
          {
            severity: 'error',
            code: 'SCHEMATRON_TIMEOUT',
            messageKey: 'diagnostics.schematron.timeout',
            source: 'schematron',
          },
        ],
      };
    case 'error':
      return {
        outcome: 'engine-error',
        fired: 0,
        phase,
        diagnostics: [
          {
            severity: 'error',
            code: 'VALIDATION_ENGINE_ERROR',
            messageKey: 'diagnostics.schematron.engineError',
            params: { detail: call.message },
            source: 'schematron',
          },
        ],
      };
  }
}
