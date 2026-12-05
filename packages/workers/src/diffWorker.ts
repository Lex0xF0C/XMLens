import { diffXml } from '@xmlens/core';
import {
  DIFF_PROTOCOL_VERSION,
  isDiffRequest,
  type DiffErrorCode,
  type DiffResponse,
} from './diffProtocol';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorResponse(id: number, code: DiffErrorCode, message: string): DiffResponse {
  return { protocolVersion: DIFF_PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

/** Dispatches one diff request; never throws. */
export function handleDiffRequest(raw: unknown): DiffResponse {
  if (!isRecord(raw)) {
    return errorResponse(-1, 'INVALID_REQUEST', 'Request must be an object.');
  }
  const id = typeof raw['id'] === 'number' && Number.isFinite(raw['id']) ? raw['id'] : -1;
  if (raw['protocolVersion'] !== DIFF_PROTOCOL_VERSION) {
    return errorResponse(id, 'UNSUPPORTED_PROTOCOL', 'Unsupported diff worker protocol version.');
  }
  if (!isDiffRequest(raw)) {
    return errorResponse(id, 'INVALID_REQUEST', 'Malformed diffXml request.');
  }
  try {
    const { left, right, options } = raw.payload;
    return {
      protocolVersion: DIFF_PROTOCOL_VERSION,
      id,
      ok: true,
      type: 'diffXml',
      result: diffXml(left, right, options),
    };
  } catch (error) {
    return errorResponse(
      id,
      'INTERNAL_ERROR',
      error instanceof Error ? error.message : String(error),
    );
  }
}

if (typeof self !== 'undefined' && 'postMessage' in self && 'addEventListener' in self) {
  self.addEventListener('message', (event: MessageEvent<unknown>) => {
    self.postMessage(handleDiffRequest(event.data));
  });
}
