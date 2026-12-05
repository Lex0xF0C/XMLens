import type { Diagnostic } from '@xmlens/core';
import type { ResourceBundle } from '@xmlens/project';

/** Versioned RPC envelope for the lazy XSLT 1.0 worker (separate from XSD, DTD, and main RPC). */
export const XSLT_PROTOCOL_VERSION = 1 as const;

export interface XsltTransformRequest {
  readonly protocolVersion: typeof XSLT_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'transformXslt';
  readonly payload: {
    /** Bundle rooted at the stylesheet; `xsl:include` / `xsl:import` / `document()` read only from it. */
    readonly bundle: ResourceBundle;
    /** Source document as the raw bytes of the editor text. */
    readonly source: Uint8Array;
    /** URI the engine uses as the source document's base (`project:/…`). */
    readonly sourceUri: string;
    /** Stylesheet parameters; values are passed as XPath string literals, never as expressions. */
    readonly params: Readonly<Record<string, string>>;
  };
}

export type XsltOutcome =
  'ok' | 'stylesheet-error' | 'transform-error' | 'source-error' | 'unsupported' | 'engine-error';

/** Effective `xsl:output` method of the result (`xml` when none is declared and the root is not `html`). */
export type XsltOutputMethod = 'xml' | 'html' | 'text';

export interface XsltTransformResult {
  readonly outcome: XsltOutcome;
  /** Serialized result; `null` unless `outcome` is `ok`. */
  readonly output: string | null;
  readonly outputMethod: XsltOutputMethod;
  readonly diagnostics: readonly Diagnostic[];
}

export interface XsltTransformSuccessResponse {
  readonly protocolVersion: typeof XSLT_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'transformXslt';
  readonly result: XsltTransformResult;
}

export type XsltErrorCode = 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR';

export interface XsltErrorResponse {
  readonly protocolVersion: typeof XSLT_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: false;
  readonly error: {
    readonly code: XsltErrorCode;
    readonly message: string;
  };
}

export type XsltResponse = XsltTransformSuccessResponse | XsltErrorResponse;

const XSLT_OUTCOMES: ReadonlySet<string> = new Set<XsltOutcome>([
  'ok',
  'stylesheet-error',
  'transform-error',
  'source-error',
  'unsupported',
  'engine-error',
]);

const XSLT_ERROR_CODES: ReadonlySet<string> = new Set<XsltErrorCode>([
  'INVALID_REQUEST',
  'UNSUPPORTED_PROTOCOL',
  'INTERNAL_ERROR',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isXsltOutcome(value: unknown): value is XsltOutcome {
  return typeof value === 'string' && XSLT_OUTCOMES.has(value);
}

function isResourceBundleLike(value: unknown): value is ResourceBundle {
  return (
    isRecord(value) &&
    typeof value['rootUri'] === 'string' &&
    value['entries'] instanceof Map &&
    Array.isArray(value['edges']) &&
    Array.isArray(value['unresolved'])
  );
}

export function isXsltTransformRequest(value: unknown): value is XsltTransformRequest {
  if (!isRecord(value) || value['protocolVersion'] !== XSLT_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['type'] !== 'transformXslt') {
    return false;
  }
  const payload = value['payload'];
  if (!isRecord(payload)) {
    return false;
  }
  if (!isResourceBundleLike(payload['bundle'])) {
    return false;
  }
  if (!(payload['source'] instanceof Uint8Array) || typeof payload['sourceUri'] !== 'string') {
    return false;
  }
  const params = payload['params'];
  return isRecord(params) && Object.values(params).every((v) => typeof v === 'string');
}

export function isXsltResponse(value: unknown): value is XsltResponse {
  if (!isRecord(value) || value['protocolVersion'] !== XSLT_PROTOCOL_VERSION) {
    return false;
  }
  if (typeof value['id'] !== 'number' || !Number.isFinite(value['id'])) {
    return false;
  }
  if (value['ok'] === true) {
    const result = value['result'];
    return (
      value['type'] === 'transformXslt' &&
      isRecord(result) &&
      isXsltOutcome(result['outcome']) &&
      Array.isArray(result['diagnostics'])
    );
  }
  if (value['ok'] === false) {
    const error = value['error'];
    return (
      isRecord(error) &&
      typeof error['code'] === 'string' &&
      XSLT_ERROR_CODES.has(error['code']) &&
      typeof error['message'] === 'string'
    );
  }
  return false;
}
