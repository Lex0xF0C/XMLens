import type { XmlDiffOptions, XmlDiffResult } from '@xmlens/core';

/** Versioned RPC envelope for the XML diff worker (separate from the other lazy workers). */
export const DIFF_PROTOCOL_VERSION = 1 as const;

export interface DiffRequest {
  readonly protocolVersion: typeof DIFF_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'diffXml';
  readonly payload: {
    readonly left: string;
    readonly right: string;
    readonly options: XmlDiffOptions;
  };
}

export interface DiffSuccessResponse {
  readonly protocolVersion: typeof DIFF_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'diffXml';
  readonly result: XmlDiffResult;
}

export type DiffErrorCode = 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR';

export interface DiffErrorResponse {
  readonly protocolVersion: typeof DIFF_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: false;
  readonly error: { readonly code: DiffErrorCode; readonly message: string };
}

export type DiffResponse = DiffSuccessResponse | DiffErrorResponse;

const DIFF_ERROR_CODES: ReadonlySet<string> = new Set<DiffErrorCode>([
  'INVALID_REQUEST',
  'UNSUPPORTED_PROTOCOL',
  'INTERNAL_ERROR',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDiffRequest(value: unknown): value is DiffRequest {
  if (!isRecord(value) || value['protocolVersion'] !== DIFF_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['type'] !== 'diffXml') {
    return false;
  }
  const payload = value['payload'];
  return (
    isRecord(payload) &&
    typeof payload['left'] === 'string' &&
    typeof payload['right'] === 'string' &&
    isRecord(payload['options'])
  );
}

export function isDiffResponse(value: unknown): value is DiffResponse {
  if (!isRecord(value) || value['protocolVersion'] !== DIFF_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['ok'] === true) {
    const result = value['result'];
    return value['type'] === 'diffXml' && isRecord(result) && typeof result['ok'] === 'boolean';
  }
  if (value['ok'] === false) {
    const error = value['error'];
    return (
      isRecord(error) &&
      typeof error['code'] === 'string' &&
      DIFF_ERROR_CODES.has(error['code']) &&
      typeof error['message'] === 'string'
    );
  }
  return false;
}
