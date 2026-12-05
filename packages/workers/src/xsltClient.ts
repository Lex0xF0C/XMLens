import type { ResourceBundle } from '@xmlens/project';
import type { WorkerLike } from './client';
import {
  isXsltResponse,
  XSLT_PROTOCOL_VERSION,
  type XsltTransformRequest,
  type XsltTransformResult,
} from './xsltProtocol';

/** Large stylesheets and sources can take a while; a synchronous engine call cannot be interrupted. */
export const DEFAULT_XSLT_TIMEOUT_MS = 30_000;

export type XsltCallResult =
  | { readonly status: 'ok'; readonly result: XsltTransformResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface XsltWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface XsltTransformInput {
  readonly bundle: ResourceBundle;
  readonly source: Uint8Array;
  readonly sourceUri: string;
  readonly params?: Readonly<Record<string, string>>;
}

export interface XsltWorkerClient {
  transform(input: XsltTransformInput): Promise<XsltCallResult>;
  /** Terminates the running transformation (a synchronous WASM call cannot be interrupted). */
  cancel(): void;
  dispose(): void;
}

/**
 * Single-flight short-lived Worker client for XSLT 1.0: spawns a fresh Worker per transformation
 * and terminates it on completion, cancellation, or timeout (default 30 s), so a runaway
 * stylesheet can never hang the app (`ADR-0019`).
 */
export function createXsltWorkerClient(
  spawn: () => WorkerLike,
  options: XsltWorkerClientOptions = {},
): XsltWorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_XSLT_TIMEOUT_MS;
  let nextId = 1;
  let active: { finish(result: XsltCallResult): void } | null = null;

  const transform: XsltWorkerClient['transform'] = (input) => {
    active?.finish({ status: 'cancelled' });
    return new Promise<XsltCallResult>((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: XsltCallResult): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        worker.removeEventListener('messageerror', onMessageError);
        worker.terminate();
        if (active === handle) {
          active = null;
        }
        resolve(result);
      };
      const handle = { finish };
      const onMessage = (event: { readonly data: unknown }): void => {
        if (!isXsltResponse(event.data) || event.data.id !== id) {
          return;
        }
        finish(
          event.data.ok
            ? { status: 'ok', result: event.data.result }
            : { status: 'error', message: event.data.error.message },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'XSLT worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'XSLT worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      const request: XsltTransformRequest = {
        protocolVersion: XSLT_PROTOCOL_VERSION,
        id,
        type: 'transformXslt',
        payload: {
          bundle: input.bundle,
          source: input.source,
          sourceUri: input.sourceUri,
          params: input.params ?? {},
        },
      };
      worker.postMessage(request);
    });
  };

  return {
    transform,
    cancel: () => active?.finish({ status: 'cancelled' }),
    dispose: () => active?.finish({ status: 'cancelled' }),
  };
}
