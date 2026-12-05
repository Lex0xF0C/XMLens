import { readZip, writeZip } from '@xmlens/project';
import { isZipRequest, ZIP_PROTOCOL_VERSION, type ZipResponse } from './zipProtocol';

function fail(id: number, code: string, message: string): ZipResponse {
  return { protocolVersion: ZIP_PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

/** Dispatches one ZIP request; never throws. */
export function handleZipRequest(raw: unknown): ZipResponse {
  const id =
    typeof raw === 'object' && raw !== null && typeof (raw as { id?: unknown }).id === 'number'
      ? (raw as { id: number }).id
      : -1;
  if (!isZipRequest(raw)) {
    return fail(id, 'INVALID_REQUEST', 'Malformed ZIP request.');
  }
  try {
    if (raw.type === 'readZip') {
      return {
        protocolVersion: ZIP_PROTOCOL_VERSION,
        id,
        ok: true,
        type: 'readZip',
        result: readZip(raw.payload.bytes),
      };
    }
    return {
      protocolVersion: ZIP_PROTOCOL_VERSION,
      id,
      ok: true,
      type: 'writeZip',
      bytes: writeZip(raw.payload.files),
    };
  } catch (error) {
    return fail(id, 'INTERNAL_ERROR', error instanceof Error ? error.message : String(error));
  }
}

if (typeof self !== 'undefined' && 'postMessage' in self && 'addEventListener' in self) {
  self.addEventListener('message', (event: MessageEvent<unknown>) => {
    self.postMessage(handleZipRequest(event.data));
  });
}
