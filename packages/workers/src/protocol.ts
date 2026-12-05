import type {
  FormatXmlResult,
  IndentStyle,
  OutlineOptions,
  WellFormednessOptions,
  WellFormednessResult,
  XmlOutlineResult,
  XmlStatsOptions,
  XmlStatsResult,
  XPathAtOffsetResult,
  XPathEvalOptions,
  XPathEvalResult,
} from '@xmlens/core';

export const WORKER_PROTOCOL_VERSION = 1 as const;

export interface CheckWellFormednessRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'checkWellFormedness';
  readonly payload: {
    readonly xml: string;
    readonly options?: WellFormednessOptions;
  };
}

export interface FormatXmlWorkerOptions {
  readonly indentStyle?: IndentStyle;
  readonly maxOutputChars?: number;
  readonly assumedEncoding?: string;
}

export interface FormatXmlRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'formatXml';
  readonly payload: {
    readonly text: string;
    readonly options?: FormatXmlWorkerOptions;
  };
}

export interface GetXPathAtOffsetRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'getXPathAtOffset';
  readonly payload: {
    readonly xml: string;
    readonly offset: number;
  };
}

export interface ComputeXmlStatsRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'computeXmlStats';
  readonly payload: {
    readonly xml: string;
    readonly options?: XmlStatsOptions;
  };
}

/**
 * Streaming statistics over raw file bytes (`ADR-0017` decision 6): the worker decodes
 * `TextDecoder` chunks with `{ stream: true }` and feeds them to the SAX parser, so the document is
 * never materialized as a single string.
 */
export interface ComputeXmlStatsFromBytesRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'computeXmlStatsFromBytes';
  readonly payload: {
    readonly bytes: Uint8Array;
    /** WHATWG `TextDecoder` label (for example `UTF-8`, `UTF-16LE`, `Shift_JIS`). */
    readonly encoding: string;
    readonly options?: XmlStatsOptions;
  };
}

export interface BuildOutlineRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'buildOutline';
  readonly payload: {
    readonly xml: string;
    readonly options?: OutlineOptions;
  };
}

export interface EvaluateXPathRequest {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly type: 'evaluateXPath';
  readonly payload: {
    readonly xml: string;
    readonly expression: string;
    readonly options?: XPathEvalOptions;
  };
}

export type WorkerRequest =
  | CheckWellFormednessRequest
  | FormatXmlRequest
  | GetXPathAtOffsetRequest
  | ComputeXmlStatsRequest
  | ComputeXmlStatsFromBytesRequest
  | BuildOutlineRequest
  | EvaluateXPathRequest;

export type WorkerErrorCode = 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR';

export interface CheckWellFormednessSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'checkWellFormedness';
  readonly result: WellFormednessResult;
}

export interface FormatXmlSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'formatXml';
  readonly result: FormatXmlResult;
}

export interface GetXPathAtOffsetSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'getXPathAtOffset';
  readonly result: XPathAtOffsetResult;
}

export interface ComputeXmlStatsSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'computeXmlStats';
  readonly result: XmlStatsResult;
}

export interface ComputeXmlStatsFromBytesSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'computeXmlStatsFromBytes';
  readonly result: XmlStatsResult;
}

export interface BuildOutlineSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'buildOutline';
  readonly result: XmlOutlineResult;
}

export interface EvaluateXPathSuccessResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: true;
  readonly type: 'evaluateXPath';
  readonly result: XPathEvalResult;
}

export type WorkerSuccessResponse =
  | CheckWellFormednessSuccessResponse
  | FormatXmlSuccessResponse
  | GetXPathAtOffsetSuccessResponse
  | ComputeXmlStatsSuccessResponse
  | ComputeXmlStatsFromBytesSuccessResponse
  | BuildOutlineSuccessResponse
  | EvaluateXPathSuccessResponse;

export interface WorkerErrorResponse {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly ok: false;
  readonly error: {
    readonly code: WorkerErrorCode;
    readonly message: string;
  };
}

export type WorkerResponse = WorkerSuccessResponse | WorkerErrorResponse;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAnalysisStatus(value: unknown): boolean {
  return value === 'ok' || value === 'empty' || value === 'not-well-formed';
}

export function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (!isRecord(value)) {
    return false;
  }
  if (value.protocolVersion !== WORKER_PROTOCOL_VERSION || typeof value.id !== 'number') {
    return false;
  }
  if (value.ok === true) {
    if (value.type === 'checkWellFormedness') {
      return isRecord(value.result);
    }
    if (value.type === 'evaluateXPath') {
      return isRecord(value.result) && typeof value.result.ok === 'boolean';
    }
    if (value.type === 'formatXml' || value.type === 'getXPathAtOffset') {
      return isRecord(value.result) && typeof value.result.ok === 'boolean';
    }
    if (
      value.type === 'computeXmlStats' ||
      value.type === 'computeXmlStatsFromBytes' ||
      value.type === 'buildOutline'
    ) {
      return isRecord(value.result) && isAnalysisStatus(value.result.status);
    }
    return false;
  }
  if (value.ok === false) {
    return (
      isRecord(value.error) &&
      typeof value.error.code === 'string' &&
      typeof value.error.message === 'string'
    );
  }
  return false;
}
