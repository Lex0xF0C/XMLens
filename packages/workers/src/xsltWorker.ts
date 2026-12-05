import {
  isXsltTransformRequest,
  XSLT_PROTOCOL_VERSION,
  type XsltErrorCode,
  type XsltResponse,
} from './xsltProtocol';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorResponse(id: number, code: XsltErrorCode, message: string): XsltResponse {
  return { protocolVersion: XSLT_PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

/** Dispatches one transformation; the libxslt WASM is imported lazily on first use. */
export async function handleXsltRequest(raw: unknown): Promise<XsltResponse> {
  if (!isRecord(raw)) {
    return errorResponse(-1, 'INVALID_REQUEST', 'Request must be an object.');
  }
  const id = typeof raw['id'] === 'number' && Number.isFinite(raw['id']) ? raw['id'] : -1;
  if (raw['protocolVersion'] !== XSLT_PROTOCOL_VERSION) {
    return errorResponse(id, 'UNSUPPORTED_PROTOCOL', 'Unsupported XSLT worker protocol version.');
  }
  if (!isXsltTransformRequest(raw)) {
    return errorResponse(id, 'INVALID_REQUEST', 'Malformed transformXslt request.');
  }
  try {
    const { isXsltSupported, loadXsltLibrary, runXslt } = await import('./xsltEngine');
    const { bundle, source, sourceUri, params } = raw.payload;
    // Unsupported browsers must not even try to load the module (it aborts without JSPI).
    const lib = isXsltSupported()
      ? await loadXsltLibrary()
      : {
          parseDocument: () => Promise.reject(new Error('unsupported')),
          parseStylesheet: () => Promise.reject(new Error('unsupported')),
        };
    const result = await runXslt(lib, { bundle, source, sourceUri, params });
    return { protocolVersion: XSLT_PROTOCOL_VERSION, id, ok: true, type: 'transformXslt', result };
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
    void handleXsltRequest(event.data).then((response) => {
      self.postMessage(response);
    });
  });
}
