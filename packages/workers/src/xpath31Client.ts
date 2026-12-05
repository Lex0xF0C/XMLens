import type { XPath31EvalResult } from '@xmlens/core';
import type { WorkerLike } from './client';
import {
  isXPath31Response,
  XPATH31_PROTOCOL_VERSION,
  type XPath31Request,
} from './xpath31Protocol';

export const DEFAULT_XPATH31_TIMEOUT_MS = 10_000;

export type XPath31CallResult =
  | { readonly status: 'ok'; readonly result: XPath31EvalResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface XPath31WorkerClient {
  evaluate(
    xml: string,
    expression: string,
    namespaces?: Readonly<Record<string, string>>,
  ): Promise<XPath31CallResult>;
  cancel(): void;
  dispose(): void;
}

/**
 * Single-flight short-lived Worker client: a synchronous evaluation cannot be interrupted, so each
 * run gets its own Worker that is terminated on completion, cancellation, or timeout.
 */
export function createXPath31WorkerClient(
  spawn: () => WorkerLike,
  options: { readonly timeoutMs?: number } = {},
): XPath31WorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_XPATH31_TIMEOUT_MS;
  let nextId = 1;
  let active: { cancel(): void } | null = null;

  const evaluate: XPath31WorkerClient['evaluate'] = (xml, expression, namespaces = {}) => {
    active?.cancel();
    return new Promise<XPath31CallResult>((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: XPath31CallResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        worker.removeEventListener('messageerror', onMessageError);
        worker.terminate();
        if (active === handle) active = null;
        resolve(result);
      };
      const handle = { cancel: () => finish({ status: 'cancelled' }) };
      const onMessage = (event: { readonly data: unknown }): void => {
        if (!isXPath31Response(event.data) || event.data.id !== id) return;
        finish(
          event.data.ok
            ? { status: 'ok', result: event.data.result }
            : { status: 'error', message: event.data.error.message },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'XPath 3.1 worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'XPath 3.1 worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      const request: XPath31Request = {
        protocolVersion: XPATH31_PROTOCOL_VERSION,
        id,
        type: 'evaluateXPath31',
        payload: { xml, expression, namespaces },
      };
      worker.postMessage(request);
    });
  };

  return { evaluate, cancel: () => active?.cancel(), dispose: () => active?.cancel() };
}
