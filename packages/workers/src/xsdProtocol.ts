import type { Diagnostic } from '@xmlens/core';
import type { ResourceBundle } from '@xmlens/project';

/** Versioned RPC envelope for the lazy XSD validation worker (separate from `protocol.ts`). */
export const XSD_PROTOCOL_VERSION = 1 as const;

export interface XsdValidateRequest {
  readonly protocolVersion: typeof XSD_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'validateXsd';
  readonly payload: {
    /** Immutable snapshot rooted at the schema; the engine reads nothing else (ADR-0009). */
    readonly bundle: ResourceBundle;
    /** Instance document as UTF-8 bytes of the editor text. */
    readonly instance: Uint8Array;
    /** Document URI of the instance (for example `untitled:1` or `project:/a.xml`). */
    readonly instanceUri: string;
  };
}

export type XsdOutcome = 'valid' | 'invalid' | 'schema-error' | 'instance-error' | 'engine-error';

export interface XsdValidationResult {
  readonly outcome: XsdOutcome;
  readonly diagnostics: readonly Diagnostic[];
}

export interface XsdValidateSuccessResponse {
  readonly protocolVersion: typeof XSD_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'validateXsd';
  readonly result: XsdValidationResult;
}

export interface XsdErrorResponse {
  readonly protocolVersion: typeof XSD_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: false;
  readonly error: {
    readonly code: 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR';
    readonly message: string;
  };
}

export type XsdResponse = XsdValidateSuccessResponse | XsdErrorResponse;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isXsdResponse(value: unknown): value is XsdResponse {
  if (!isRecord(value) || value['protocolVersion'] !== XSD_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number') {
    return false;
  }
  if (value['ok'] === true) {
    const result = value['result'];
    return (
      value['type'] === 'validateXsd' &&
      isRecord(result) &&
      typeof result['outcome'] === 'string' &&
      Array.isArray(result['diagnostics'])
    );
  }
  if (value['ok'] === false) {
    const error = value['error'];
    return (
      isRecord(error) && typeof error['code'] === 'string' && typeof error['message'] === 'string'
    );
  }
  return false;
}
