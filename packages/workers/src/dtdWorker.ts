import {
  DTD_PROTOCOL_VERSION,
  isDtdValidateRequest,
  type DtdErrorCode,
  type DtdResponse,
} from './dtdProtocol';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorResponse(id: number, code: DtdErrorCode, message: string): DtdResponse {
  return { protocolVersion: DTD_PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

/** Dispatches one DTD validation request; `libxml2-wasm` is imported lazily on first use. */
export async function handleDtdRequest(raw: unknown): Promise<DtdResponse> {
  if (!isRecord(raw)) {
    return errorResponse(-1, 'INVALID_REQUEST', 'Request must be an object.');
  }
  const id = typeof raw['id'] === 'number' && Number.isFinite(raw['id']) ? raw['id'] : -1;
  if (raw['protocolVersion'] !== DTD_PROTOCOL_VERSION) {
    return errorResponse(id, 'UNSUPPORTED_PROTOCOL', 'Unsupported DTD worker protocol version.');
  }
  if (!isDtdValidateRequest(raw)) {
    return errorResponse(id, 'INVALID_REQUEST', 'Malformed validateDtd request.');
  }
  try {
    const { validateAgainstDtd } = await import('./dtdEngine');
    const { dtd, instance, instanceUri, dtdUri } = raw.payload;
    const result = await validateAgainstDtd(dtd, instance, instanceUri, dtdUri);
    return { protocolVersion: DTD_PROTOCOL_VERSION, id, ok: true, type: 'validateDtd', result };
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
    void handleDtdRequest(event.data).then((response) => {
      self.postMessage(response);
    });
  });
}
