import { XSD_PROTOCOL_VERSION, type XsdResponse } from './xsdProtocol';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorResponse(
  id: number,
  code: 'INVALID_REQUEST' | 'UNSUPPORTED_PROTOCOL' | 'INTERNAL_ERROR',
  message: string,
): XsdResponse {
  return { protocolVersion: XSD_PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

/** Dispatches one XSD request; the engine (and its WASM) is imported only on first use. */
export async function handleXsdRequest(raw: unknown): Promise<XsdResponse> {
  if (!isRecord(raw)) {
    return errorResponse(-1, 'INVALID_REQUEST', 'Request must be an object.');
  }
  const id = typeof raw['id'] === 'number' ? raw['id'] : -1;
  if (raw['protocolVersion'] !== XSD_PROTOCOL_VERSION) {
    return errorResponse(id, 'UNSUPPORTED_PROTOCOL', 'Unsupported XSD worker protocol version.');
  }
  const payload = raw['payload'];
  if (
    raw['type'] !== 'validateXsd' ||
    !isRecord(payload) ||
    !isRecord(payload['bundle']) ||
    !(payload['instance'] instanceof Uint8Array) ||
    typeof payload['instanceUri'] !== 'string'
  ) {
    return errorResponse(id, 'INVALID_REQUEST', 'Malformed validateXsd request.');
  }
  try {
    const { validateAgainstXsd } = await import('./xsdEngine');
    const result = await validateAgainstXsd(
      payload['bundle'] as unknown as Parameters<typeof validateAgainstXsd>[0],
      payload['instance'],
      payload['instanceUri'],
    );
    return { protocolVersion: XSD_PROTOCOL_VERSION, id, ok: true, type: 'validateXsd', result };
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
    void handleXsdRequest(event.data).then((response) => {
      self.postMessage(response);
    });
  });
}
