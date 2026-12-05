import type { ResourceBundle } from '@xmlens/project';
import type { WorkerLike } from './client';
import {
  SCHEMATRON_PROTOCOL_VERSION,
  isSchematronResponse,
  type SchematronValidateRequest,
  type SchematronValidationOutput,
} from './schematronProtocol';

export const DEFAULT_SCHEMATRON_TIMEOUT_MS = 10_000;

export type SchematronCallResult =
  | { readonly status: 'ok'; readonly result: SchematronValidationOutput }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface SchematronWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface SchematronWorkerClient {
  validate(
    schema: Uint8Array | ResourceBundle,
    instance: Uint8Array,
    phase?: string,
  ): Promise<SchematronCallResult>;
  /** Terminates the running validation (a synchronous run cannot be interrupted). */
  cancel(): void;
  dispose(): void;
}

/**
 * Single-flight short-lived Worker client for Schematron validation: lazy-spawns a Worker per validation
 * and terminates it on completion, cancellation, or timeout (default 10 s).
 */
export function createSchematronWorkerClient(
  spawn: () => WorkerLike,
  options: SchematronWorkerClientOptions = {},
): SchematronWorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SCHEMATRON_TIMEOUT_MS;
  let nextId = 1;
  let active: { finish(result: SchematronCallResult): void } | null = null;

  const validate: SchematronWorkerClient['validate'] = (schema, instance, phase) => {
    active?.finish({ status: 'cancelled' });
    return new Promise<SchematronCallResult>((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: SchematronCallResult): void => {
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
        if (!isSchematronResponse(event.data) || event.data.id !== id) {
          return;
        }
        finish(
          event.data.ok
            ? { status: 'ok', result: event.data.result }
            : { status: 'error', message: event.data.error.message },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'Schematron worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'Schematron worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      const request: SchematronValidateRequest = {
        protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
        id,
        type: 'validateSchematron',
        payload: {
          schema,
          instance,
          ...(phase !== undefined && phase !== '' ? { phase } : {}),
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
