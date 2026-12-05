import type { ResourceBundle } from '@xmlens/project';
import type { WorkerLike } from './client';
import {
  DTD_PROTOCOL_VERSION,
  isDtdResponse,
  type DtdValidateRequest,
  type DtdValidationResult,
} from './dtdProtocol';

export const DEFAULT_DTD_TIMEOUT_MS = 10_000;

export type DtdCallResult =
  | { readonly status: 'ok'; readonly result: DtdValidationResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface DtdWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface DtdWorkerClient {
  validate(
    dtd: Uint8Array | ResourceBundle,
    instance: Uint8Array,
    instanceUri: string,
    dtdUri?: string,
  ): Promise<DtdCallResult>;
  /** Terminates the running validation (a synchronous WASM call cannot be interrupted). */
  cancel(): void;
  dispose(): void;
}

/**
 * Single-flight short-lived Worker client for DTD validation: lazy-spawns a Worker per validation
 * and terminates it on completion, cancellation, or timeout (default 10 s).
 */
export function createDtdWorkerClient(
  spawn: () => WorkerLike,
  options: DtdWorkerClientOptions = {},
): DtdWorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DTD_TIMEOUT_MS;
  let nextId = 1;
  let active: { finish(result: DtdCallResult): void } | null = null;

  const validate: DtdWorkerClient['validate'] = (dtd, instance, instanceUri, dtdUri) => {
    active?.finish({ status: 'cancelled' });
    return new Promise<DtdCallResult>((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: DtdCallResult): void => {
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
        if (!isDtdResponse(event.data) || event.data.id !== id) {
          return;
        }
        finish(
          event.data.ok
            ? { status: 'ok', result: event.data.result }
            : { status: 'error', message: event.data.error.message },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'DTD worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'DTD worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      const request: DtdValidateRequest = {
        protocolVersion: DTD_PROTOCOL_VERSION,
        id,
        type: 'validateDtd',
        payload: {
          dtd,
          instance,
          instanceUri,
          ...(dtdUri !== undefined ? { dtdUri } : {}),
        },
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
