import type { Diagnostic } from '@xmlens/core';
import type { ResourceBundle } from '@xmlens/project';

/** Versioned RPC envelope for the lazy DTD validation worker (separate from XSD and main RPC). */
export const DTD_PROTOCOL_VERSION = 1 as const;

export interface DtdValidateRequest {
  readonly protocolVersion: typeof DTD_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'validateDtd';
  readonly payload: {
    /** DTD content as UTF-8 bytes or a prebuilt `ResourceBundle` rooted at the DTD. */
    readonly dtd: Uint8Array | ResourceBundle;
    /** Instance document as UTF-8 bytes of the editor text. */
    readonly instance: Uint8Array;
    /** Document URI of the instance (for example `untitled:1` or `project:/a.xml`). */
    readonly instanceUri: string;
    /** Optional URI label for the DTD when `dtd` is provided as raw bytes. */
    readonly dtdUri?: string;
  };
}

export type DtdOutcome = 'valid' | 'invalid' | 'dtd-error' | 'instance-error' | 'engine-error';

export interface DtdValidationResult {
  readonly outcome: DtdOutcome;
  readonly diagnostics: readonly Diagnostic[];
}

export interface DtdValidateSuccessResponse {
  readonly protocolVersion: typeof DTD_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'validateDtd';
  readonly result: DtdValidationResult;
}

export type DtdErrorCode = 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR';

export interface DtdErrorResponse {
  readonly protocolVersion: typeof DTD_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: false;
  readonly error: {
    readonly code: DtdErrorCode;
    readonly message: string;
  };
}

export type DtdResponse = DtdValidateSuccessResponse | DtdErrorResponse;

const DTD_OUTCOMES: ReadonlySet<string> = new Set<DtdOutcome>([
  'valid',
  'invalid',
  'dtd-error',
  'instance-error',
  'engine-error',
]);

const DTD_ERROR_CODES: ReadonlySet<string> = new Set<DtdErrorCode>([
  'INVALID_REQUEST',
  'UNSUPPORTED_PROTOCOL',
  'INTERNAL_ERROR',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDtdOutcome(value: unknown): value is DtdOutcome {
  return typeof value === 'string' && DTD_OUTCOMES.has(value);
}

function isResourceBundleLike(value: unknown): value is ResourceBundle {
  return (
    isRecord(value) &&
    typeof value['rootUri'] === 'string' &&
    value['entries'] instanceof Map &&
    Array.isArray(value['unresolved'])
  );
}

export function isDtdValidateRequest(value: unknown): value is DtdValidateRequest {
  if (!isRecord(value) || value['protocolVersion'] !== DTD_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['type'] !== 'validateDtd') {
    return false;
  }
  const payload = value['payload'];
  if (!isRecord(payload)) {
    return false;
  }
  const dtd = payload['dtd'];
  if (!(dtd instanceof Uint8Array) && !isResourceBundleLike(dtd)) {
    return false;
  }
  if (!(payload['instance'] instanceof Uint8Array)) {
    return false;
  }
  if (typeof payload['instanceUri'] !== 'string') {
    return false;
  }
  if (payload['dtdUri'] !== undefined && typeof payload['dtdUri'] !== 'string') {
    return false;
  }
  return true;
}

export function isDtdResponse(value: unknown): value is DtdResponse {
  if (!isRecord(value) || value['protocolVersion'] !== DTD_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['ok'] === true) {
    const result = value['result'];
    return (
      value['type'] === 'validateDtd' &&
      isRecord(result) &&
      isDtdOutcome(result['outcome']) &&
      Array.isArray(result['diagnostics'])
    );
  }
  if (value['ok'] === false) {
    const error = value['error'];
    return (
      isRecord(error) &&
      typeof error['code'] === 'string' &&
      DTD_ERROR_CODES.has(error['code']) &&
      typeof error['message'] === 'string'
    );
  }
  return false;
}
