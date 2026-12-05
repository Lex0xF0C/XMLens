import type { ResourceBundle } from '@xmlens/project';
import type { WorkerLike } from './client';
import {
  isXsdResponse,
  XSD_PROTOCOL_VERSION,
  type XsdValidateRequest,
  type XsdValidationResult,
} from './xsdProtocol';

export const DEFAULT_XSD_TIMEOUT_MS = 30_000;

export type XsdCallResult =
  | { readonly status: 'ok'; readonly result: XsdValidationResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface XsdWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface XsdWorkerClient {
  validate(
    bundle: ResourceBundle,
    instance: Uint8Array,
    instanceUri: string,
  ): Promise<XsdCallResult>;
  /** Terminates the running validation (a synchronous WASM call cannot be interrupted). */
  cancel(): void;
  dispose(): void;
}

/**
 * One short-lived Worker per validation: the libxml2 input provider is process-global and a
 * synchronous call cannot be interrupted, so timeout and cancellation both mean terminate.
 */
export function createXsdWorkerClient(
  spawn: () => WorkerLike,
  options: XsdWorkerClientOptions = {},
): XsdWorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_XSD_TIMEOUT_MS;
  let nextId = 1;
  let active: { finish(result: XsdCallResult): void } | null = null;

  const validate: XsdWorkerClient['validate'] = (bundle, instance, instanceUri) => {
    active?.finish({ status: 'cancelled' });
    return new Promise<XsdCallResult>((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: XsdCallResult): void => {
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
        if (!isXsdResponse(event.data) || event.data.id !== id) {
          return;
        }
        finish(
          event.data.ok
            ? { status: 'ok', result: event.data.result }
            : { status: 'error', message: event.data.error.message },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'XSD worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'XSD worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      const request: XsdValidateRequest = {
        protocolVersion: XSD_PROTOCOL_VERSION,
        id,
        type: 'validateXsd',
        payload: { bundle, instance, instanceUri },
      };
      worker.postMessage(request);
    });
  };

  return {
    validate,
    cancel: () => active?.finish({ status: 'cancelled' }),
    dispose: () => active?.finish({ status: 'cancelled' }),
  };
}
