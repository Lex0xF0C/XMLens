import type { XPath31EvalResult } from '@xmlens/core';

/** Versioned RPC envelope for the XPath 3.1 worker (separate lazy worker, `ADR-0025`). */
export const XPATH31_PROTOCOL_VERSION = 1 as const;

export interface XPath31Request {
  readonly protocolVersion: typeof XPATH31_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'evaluateXPath31';
  readonly payload: {
    readonly xml: string;
    readonly expression: string;
    readonly namespaces: Readonly<Record<string, string>>;
  };
}

export type XPath31Response =
  | {
      readonly protocolVersion: typeof XPATH31_PROTOCOL_VERSION;
      readonly id: number;
      readonly ok: true;
      readonly result: XPath31EvalResult;
    }
  | {
      readonly protocolVersion: typeof XPATH31_PROTOCOL_VERSION;
      readonly id: number;
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string };
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isXPath31Request(value: unknown): value is XPath31Request {
  if (!isRecord(value) || value['protocolVersion'] !== XPATH31_PROTOCOL_VERSION) return false;
  const p = value['payload'];
  return (
    value['type'] === 'evaluateXPath31' &&
    typeof value['id'] === 'number' &&
    isRecord(p) &&
    typeof p['xml'] === 'string' &&
    typeof p['expression'] === 'string' &&
    isRecord(p['namespaces']) &&
    Object.values(p['namespaces']).every((v) => typeof v === 'string')
  );
}

export function isXPath31Response(value: unknown): value is XPath31Response {
  return (
    isRecord(value) &&
    value['protocolVersion'] === XPATH31_PROTOCOL_VERSION &&
    typeof value['id'] === 'number' &&
    typeof value['ok'] === 'boolean'
  );
}
