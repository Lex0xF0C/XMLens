import {
  SCHEMATRON_PROTOCOL_VERSION,
  isSchematronValidateRequest,
  type SchematronErrorCode,
  type SchematronResponse,
} from './schematronProtocol';
import { validateWithSchematron } from './schematronEngine';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorResponse(id: number, code: SchematronErrorCode, message: string): SchematronResponse {
  return { protocolVersion: SCHEMATRON_PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

/** Dispatches one Schematron validation request. */
export function handleSchematronRequest(raw: unknown): SchematronResponse {
  if (!isRecord(raw)) {
    return errorResponse(-1, 'INVALID_REQUEST', 'Request must be an object.');
  }
  const id = typeof raw['id'] === 'number' && Number.isFinite(raw['id']) ? raw['id'] : -1;
  if (raw['protocolVersion'] !== SCHEMATRON_PROTOCOL_VERSION) {
    return errorResponse(
      id,
      'UNSUPPORTED_PROTOCOL',
      'Unsupported Schematron worker protocol version.',
    );
  }
  if (!isSchematronValidateRequest(raw)) {
    return errorResponse(id, 'INVALID_REQUEST', 'Malformed validateSchematron request.');
  }
  try {
    const { schema, instance, phase } = raw.payload;
    const result = validateWithSchematron(schema, instance, phase);
    return {
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id,
      ok: true,
      type: 'validateSchematron',
      result,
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
    self.postMessage(handleSchematronRequest(event.data));
  });
}
