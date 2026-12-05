import {
  isXPath31Request,
  XPATH31_PROTOCOL_VERSION,
  type XPath31Response,
} from './xpath31Protocol';
import { evaluateXPath31 } from './xpath31Engine';

/** Dispatches one XPath 3.1 request; never throws. */
export function handleXPath31Request(raw: unknown): XPath31Response {
  const id =
    typeof raw === 'object' && raw !== null && typeof (raw as { id?: unknown }).id === 'number'
      ? (raw as { id: number }).id
      : -1;
  if (!isXPath31Request(raw)) {
    return {
      protocolVersion: XPATH31_PROTOCOL_VERSION,
      id,
      ok: false,
      error: { code: 'INVALID_REQUEST', message: 'Malformed evaluateXPath31 request.' },
    };
  }
  try {
    const { xml, expression, namespaces } = raw.payload;
    return {
      protocolVersion: XPATH31_PROTOCOL_VERSION,
      id,
      ok: true,
      result: evaluateXPath31(xml, expression, { namespaces }),
    };
  } catch (error) {
    return {
      protocolVersion: XPATH31_PROTOCOL_VERSION,
      id,
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

if (typeof self !== 'undefined' && 'postMessage' in self && 'addEventListener' in self) {
  self.addEventListener('message', (event: MessageEvent<unknown>) => {
    self.postMessage(handleXPath31Request(event.data));
  });
}
