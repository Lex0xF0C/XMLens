import {
  buildOutline,
  checkWellFormedness,
  computeXmlStats,
  computeXmlStatsStreaming,
  evaluateXPath,
  formatXml,
  getXPathAtOffset,
  type FormatXmlOptions,
  type IndentStyle,
  type OutlineOptions,
  type WellFormednessOptions,
  type XmlStatsOptions,
  type XPathEvalOptions,
} from '@xmlens/core';
import { isRecord, WORKER_PROTOCOL_VERSION, type WorkerResponse } from './protocol';

function parseWellFormednessOptions(raw: unknown): WellFormednessOptions | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!isRecord(raw)) {
    return undefined;
  }
  const result: { maxDiagnostics?: number; assumedEncoding?: string } = {};
  if (typeof raw.maxDiagnostics === 'number' && Number.isFinite(raw.maxDiagnostics)) {
    result.maxDiagnostics = raw.maxDiagnostics;
  }
  if (typeof raw.assumedEncoding === 'string') {
    result.assumedEncoding = raw.assumedEncoding;
  }
  return result;
}

function isValidIndentStyle(value: unknown): value is IndentStyle {
  return value === 'spaces-2' || value === 'spaces-4' || value === 'tab';
}

type ParsedFormatOptions =
  | { readonly ok: true; readonly options?: FormatXmlOptions }
  | { readonly ok: false; readonly message: string };

function parseFormatXmlOptionsStrict(raw: unknown): ParsedFormatOptions {
  if (raw === undefined) {
    return { ok: true };
  }
  if (!isRecord(raw)) {
    return { ok: false, message: 'Payload "options" must be an object when provided.' };
  }

  let indentStyle: IndentStyle | undefined;
  if (raw.indentStyle !== undefined) {
    if (!isValidIndentStyle(raw.indentStyle)) {
      return {
        ok: false,
        message: 'Option "indentStyle" must be one of "spaces-2", "spaces-4", or "tab".',
      };
    }
    indentStyle = raw.indentStyle;
  }

  let maxOutputChars: number | undefined;
  if (raw.maxOutputChars !== undefined) {
    if (
      typeof raw.maxOutputChars !== 'number' ||
      !Number.isFinite(raw.maxOutputChars) ||
      raw.maxOutputChars < 0
    ) {
      return {
        ok: false,
        message: 'Option "maxOutputChars" must be a finite non-negative number.',
      };
    }
    maxOutputChars = Math.floor(raw.maxOutputChars);
  }

  let assumedEncoding: string | undefined;
  if (raw.assumedEncoding !== undefined) {
    if (typeof raw.assumedEncoding !== 'string') {
      return {
        ok: false,
        message: 'Option "assumedEncoding" must be a string.',
      };
    }
    assumedEncoding = raw.assumedEncoding;
  }

  const options: FormatXmlOptions = {
    ...(indentStyle !== undefined ? { indentStyle } : {}),
    ...(maxOutputChars !== undefined ? { maxOutputChars } : {}),
    ...(assumedEncoding !== undefined ? { wellFormednessOptions: { assumedEncoding } } : {}),
  };
  return { ok: true, options };
}

type ParsedStatsOptions =
  | { readonly ok: true; readonly options?: XmlStatsOptions }
  | { readonly ok: false; readonly message: string };

function parseXmlStatsOptionsStrict(raw: unknown): ParsedStatsOptions {
  if (raw === undefined) {
    return { ok: true };
  }
  if (!isRecord(raw)) {
    return { ok: false, message: 'Payload "options" must be an object when provided.' };
  }

  let maxElements: number | undefined;
  if (raw.maxElements !== undefined) {
    if (
      typeof raw.maxElements !== 'number' ||
      !Number.isFinite(raw.maxElements) ||
      raw.maxElements < 1
    ) {
      return {
        ok: false,
        message: 'Option "maxElements" must be a finite number >= 1.',
      };
    }
    maxElements = Math.floor(raw.maxElements);
  }

  let topHotspots: number | undefined;
  if (raw.topHotspots !== undefined) {
    if (
      typeof raw.topHotspots !== 'number' ||
      !Number.isFinite(raw.topHotspots) ||
      raw.topHotspots < 0
    ) {
      return {
        ok: false,
        message: 'Option "topHotspots" must be a finite non-negative number.',
      };
    }
    topHotspots = Math.floor(raw.topHotspots);
  }

  let assumedEncoding: string | undefined;
  if (raw.assumedEncoding !== undefined) {
    if (typeof raw.assumedEncoding !== 'string') {
      return {
        ok: false,
        message: 'Option "assumedEncoding" must be a string.',
      };
    }
    assumedEncoding = raw.assumedEncoding;
  }

  const options: XmlStatsOptions = {
    ...(maxElements !== undefined ? { maxElements } : {}),
    ...(topHotspots !== undefined ? { topHotspots } : {}),
    ...(assumedEncoding !== undefined ? { assumedEncoding } : {}),
  };
  return { ok: true, options };
}

type ParsedOutlineOptions =
  | { readonly ok: true; readonly options?: OutlineOptions }
  | { readonly ok: false; readonly message: string };

function parseOutlineOptionsStrict(raw: unknown): ParsedOutlineOptions {
  if (raw === undefined) {
    return { ok: true };
  }
  if (!isRecord(raw)) {
    return { ok: false, message: 'Payload "options" must be an object when provided.' };
  }

  let maxNodes: number | undefined;
  if (raw.maxNodes !== undefined) {
    if (typeof raw.maxNodes !== 'number' || !Number.isFinite(raw.maxNodes) || raw.maxNodes < 1) {
      return {
        ok: false,
        message: 'Option "maxNodes" must be a finite number >= 1.',
      };
    }
    maxNodes = Math.floor(raw.maxNodes);
  }

  let assumedEncoding: string | undefined;
  if (raw.assumedEncoding !== undefined) {
    if (typeof raw.assumedEncoding !== 'string') {
      return {
        ok: false,
        message: 'Option "assumedEncoding" must be a string.',
      };
    }
    assumedEncoding = raw.assumedEncoding;
  }

  const options: OutlineOptions = {
    ...(maxNodes !== undefined ? { maxNodes } : {}),
    ...(assumedEncoding !== undefined ? { assumedEncoding } : {}),
  };
  return { ok: true, options };
}

type ParsedXPathOptions =
  | { readonly ok: true; readonly options?: XPathEvalOptions }
  | { readonly ok: false; readonly message: string };

function parseXPathEvalOptionsStrict(raw: unknown): ParsedXPathOptions {
  if (raw === undefined) {
    return { ok: true };
  }
  if (!isRecord(raw)) {
    return { ok: false, message: 'Payload "options" must be an object when provided.' };
  }
  let namespaces: Record<string, string> | undefined;
  if (raw.namespaces !== undefined) {
    if (!isRecord(raw.namespaces)) {
      return { ok: false, message: 'Option "namespaces" must be an object.' };
    }
    namespaces = {};
    for (const [prefix, uri] of Object.entries(raw.namespaces)) {
      if (typeof uri !== 'string') {
        return { ok: false, message: 'Option "namespaces" values must be strings.' };
      }
      namespaces[prefix] = uri;
    }
  }
  const numbers: { maxResults?: number; maxNodes?: number; maxOps?: number; timeoutMs?: number } =
    {};
  for (const key of ['maxResults', 'maxNodes', 'maxOps', 'timeoutMs'] as const) {
    const v = raw[key];
    if (v !== undefined) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) {
        return { ok: false, message: `Option "${key}" must be a finite number >= 1.` };
      }
      numbers[key] = Math.floor(v);
    }
  }
  if (raw.assumedEncoding !== undefined && typeof raw.assumedEncoding !== 'string') {
    return { ok: false, message: 'Option "assumedEncoding" must be a string.' };
  }
  const options: XPathEvalOptions = {
    ...numbers,
    ...(namespaces !== undefined ? { namespaces } : {}),
    ...(typeof raw.assumedEncoding === 'string' ? { assumedEncoding: raw.assumedEncoding } : {}),
  };
  return { ok: true, options };
}

/** Bytes decoded per step when streaming statistics (keeps transient strings around 1 MiB). */
const STREAM_DECODE_CHUNK_BYTES = 1024 * 1024;

function* decodeBytesInChunks(
  bytes: Uint8Array,
  decoder: TextDecoder,
  onDecodeError: (err: unknown) => void,
): Generator<string> {
  try {
    for (let offset = 0; offset < bytes.byteLength; offset += STREAM_DECODE_CHUNK_BYTES) {
      yield decoder.decode(bytes.subarray(offset, offset + STREAM_DECODE_CHUNK_BYTES), {
        stream: true,
      });
    }
    // Flush any buffered partial sequence; a fatal decoder throws on truncated input here.
    yield decoder.decode();
  } catch (err: unknown) {
    // The statistics parser would otherwise report the failure as malformed XML.
    onDecodeError(err);
  }
}

function invalidRequestResponse(id: number, message: string): WorkerResponse {
  return {
    protocolVersion: WORKER_PROTOCOL_VERSION,
    id,
    ok: false,
    error: {
      code: 'INVALID_REQUEST',
      message,
    },
  };
}

/**
 * Pure, Node-testable worker request dispatcher.
 * Validates the versioned RPC envelope and runs `@xmlens/core` checks/formatting/analysis without DOM dependencies.
 */
export function handleWorkerRequest(rawRequest: unknown): WorkerResponse {
  if (!isRecord(rawRequest)) {
    return invalidRequestResponse(-1, 'Worker request must be a non-null object.');
  }

  const requestId = typeof rawRequest.id === 'number' ? rawRequest.id : -1;

  if (rawRequest.protocolVersion !== WORKER_PROTOCOL_VERSION) {
    return {
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: requestId,
      ok: false,
      error: {
        code: 'UNSUPPORTED_PROTOCOL',
        message: `Unsupported worker protocol version: ${String(rawRequest.protocolVersion)}`,
      },
    };
  }

  if (typeof rawRequest.id !== 'number' || !Number.isInteger(rawRequest.id) || rawRequest.id < 0) {
    return invalidRequestResponse(requestId, 'Worker request id must be a non-negative integer.');
  }

  if (!isRecord(rawRequest.payload)) {
    return invalidRequestResponse(
      rawRequest.id,
      'Unsupported worker request type or missing payload.',
    );
  }

  if (rawRequest.type === 'checkWellFormedness') {
    if (typeof rawRequest.payload.xml !== 'string') {
      return invalidRequestResponse(rawRequest.id, 'Payload "xml" must be a string.');
    }

    try {
      const options = parseWellFormednessOptions(rawRequest.payload.options);
      const result = checkWellFormedness(rawRequest.payload.xml, options);
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'checkWellFormedness',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (rawRequest.type === 'formatXml') {
    if (typeof rawRequest.payload.text !== 'string') {
      return invalidRequestResponse(rawRequest.id, 'Payload "text" must be a string.');
    }

    const parsedOptions = parseFormatXmlOptionsStrict(rawRequest.payload.options);
    if (!parsedOptions.ok) {
      return invalidRequestResponse(rawRequest.id, parsedOptions.message);
    }

    try {
      const result = formatXml(rawRequest.payload.text, parsedOptions.options);
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'formatXml',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (rawRequest.type === 'getXPathAtOffset') {
    if (typeof rawRequest.payload.xml !== 'string') {
      return invalidRequestResponse(rawRequest.id, 'Payload "xml" must be a string.');
    }
    if (
      typeof rawRequest.payload.offset !== 'number' ||
      !Number.isFinite(rawRequest.payload.offset)
    ) {
      return invalidRequestResponse(rawRequest.id, 'Payload "offset" must be a finite number.');
    }

    try {
      const result = getXPathAtOffset(rawRequest.payload.xml, rawRequest.payload.offset);
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'getXPathAtOffset',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (rawRequest.type === 'computeXmlStats') {
    if (typeof rawRequest.payload.xml !== 'string') {
      return invalidRequestResponse(rawRequest.id, 'Payload "xml" must be a string.');
    }

    const parsedOptions = parseXmlStatsOptionsStrict(rawRequest.payload.options);
    if (!parsedOptions.ok) {
      return invalidRequestResponse(rawRequest.id, parsedOptions.message);
    }

    try {
      const result = computeXmlStats(rawRequest.payload.xml, parsedOptions.options);
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'computeXmlStats',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (rawRequest.type === 'computeXmlStatsFromBytes') {
    const { bytes, encoding } = rawRequest.payload;
    if (!(bytes instanceof Uint8Array)) {
      return invalidRequestResponse(rawRequest.id, 'Payload "bytes" must be a Uint8Array.');
    }
    if (typeof encoding !== 'string' || encoding.length === 0) {
      return invalidRequestResponse(
        rawRequest.id,
        'Payload "encoding" must be a non-empty string.',
      );
    }
    const parsedOptions = parseXmlStatsOptionsStrict(rawRequest.payload.options);
    if (!parsedOptions.ok) {
      return invalidRequestResponse(rawRequest.id, parsedOptions.message);
    }
    let decoder: TextDecoder;
    try {
      decoder = new TextDecoder(encoding, { fatal: true });
    } catch {
      return invalidRequestResponse(rawRequest.id, `Unsupported encoding label: ${encoding}`);
    }

    try {
      let decodeError: unknown;
      const result = computeXmlStatsStreaming(
        decodeBytesInChunks(bytes, decoder, (err) => {
          decodeError = err;
        }),
        // Streaming memory does not grow with element count, so the 500,000-element cap of the
        // whole-string path is lifted here unless the caller sets one (`ADR-0017` follow-up).
        { maxElements: Number.MAX_SAFE_INTEGER, ...parsedOptions.options },
      );
      if (decodeError !== undefined) {
        throw decodeError;
      }
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'computeXmlStatsFromBytes',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (rawRequest.type === 'buildOutline') {
    if (typeof rawRequest.payload.xml !== 'string') {
      return invalidRequestResponse(rawRequest.id, 'Payload "xml" must be a string.');
    }

    const parsedOptions = parseOutlineOptionsStrict(rawRequest.payload.options);
    if (!parsedOptions.ok) {
      return invalidRequestResponse(rawRequest.id, parsedOptions.message);
    }

    try {
      const result = buildOutline(rawRequest.payload.xml, parsedOptions.options);
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'buildOutline',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (rawRequest.type === 'evaluateXPath') {
    if (
      typeof rawRequest.payload.xml !== 'string' ||
      typeof rawRequest.payload.expression !== 'string'
    ) {
      return invalidRequestResponse(
        rawRequest.id,
        'Payload "xml" and "expression" must be strings.',
      );
    }
    const parsedOptions = parseXPathEvalOptionsStrict(rawRequest.payload.options);
    if (!parsedOptions.ok) {
      return invalidRequestResponse(rawRequest.id, parsedOptions.message);
    }
    try {
      const result = evaluateXPath(
        rawRequest.payload.xml,
        rawRequest.payload.expression,
        parsedOptions.options,
      );
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: true,
        type: 'evaluateXPath',
        result,
      };
    } catch (err: unknown) {
      return {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: rawRequest.id,
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  return invalidRequestResponse(
    rawRequest.id,
    'Unsupported worker request type or missing payload.',
  );
}
