import type { Diagnostic } from '@xmlens/core';

/** Versioned RPC envelope for the lazy Schematron validation worker (separate from XSD, DTD, and main RPC). */
export const SCHEMATRON_PROTOCOL_VERSION = 1 as const;

export interface SchematronValidateRequest {
  readonly protocolVersion: typeof SCHEMATRON_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'validateSchematron';
  readonly payload: {
    /** Schematron schema as UTF-8 bytes. */
    readonly schema: Uint8Array;
    /** Instance document as UTF-8 bytes of the editor text. */
    readonly instance: Uint8Array;
    /** Phase ID to activate; omitted means the schema default (or `#ALL`). */
    readonly phase?: string;
  };
}

export type SchematronOutcome =
  'valid' | 'invalid' | 'schema-error' | 'instance-error' | 'limit' | 'engine-error';

export interface SchematronValidationOutput {
  readonly outcome: SchematronOutcome;
  readonly diagnostics: readonly Diagnostic[];
  /** Number of rule firings (0 when validation did not run). */
  readonly fired: number;
}

export interface SchematronValidateSuccessResponse {
  readonly protocolVersion: typeof SCHEMATRON_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'validateSchematron';
  readonly result: SchematronValidationOutput;
}

export type SchematronErrorCode = 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR';

export interface SchematronErrorResponse {
  readonly protocolVersion: typeof SCHEMATRON_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: false;
  readonly error: {
    readonly code: SchematronErrorCode;
    readonly message: string;
  };
}

export type SchematronResponse = SchematronValidateSuccessResponse | SchematronErrorResponse;

const OUTCOMES: ReadonlySet<string> = new Set<SchematronOutcome>([
  'valid',
  'invalid',
  'schema-error',
  'instance-error',
  'limit',
  'engine-error',
]);

const ERROR_CODES: ReadonlySet<string> = new Set<SchematronErrorCode>([
  'INVALID_REQUEST',
  'UNSUPPORTED_PROTOCOL',
  'INTERNAL_ERROR',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSchematronOutcome(value: unknown): value is SchematronOutcome {
  return typeof value === 'string' && OUTCOMES.has(value);
}

export function isSchematronValidateRequest(value: unknown): value is SchematronValidateRequest {
  if (!isRecord(value) || value['protocolVersion'] !== SCHEMATRON_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['type'] !== 'validateSchematron') {
    return false;
  }
  const payload = value['payload'];
  if (!isRecord(payload)) {
    return false;
  }
  if (!(payload['schema'] instanceof Uint8Array) || !(payload['instance'] instanceof Uint8Array)) {
    return false;
  }
  return payload['phase'] === undefined || typeof payload['phase'] === 'string';
}

export function isSchematronResponse(value: unknown): value is SchematronResponse {
  if (!isRecord(value) || value['protocolVersion'] !== SCHEMATRON_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['ok'] === true) {
    const result = value['result'];
    return (
      value['type'] === 'validateSchematron' &&
      isRecord(result) &&
      isSchematronOutcome(result['outcome']) &&
      Array.isArray(result['diagnostics']) &&
      typeof result['fired'] === 'number'
    );
  }
  if (value['ok'] === false) {
    const error = value['error'];
    return (
      isRecord(error) &&
      typeof error['code'] === 'string' &&
      ERROR_CODES.has(error['code']) &&
      typeof error['message'] === 'string'
    );
  }
  return false;
}
