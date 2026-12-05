import type { XmlDiffOptions, XmlDiffResult } from '@xmlens/core';
import type { WorkerLike } from './client';
import { DIFF_PROTOCOL_VERSION, isDiffResponse, type DiffRequest } from './diffProtocol';

export const DEFAULT_DIFF_TIMEOUT_MS = 20_000;

export type DiffCallResult =
  | { readonly status: 'ok'; readonly result: XmlDiffResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface DiffWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface DiffWorkerClient {
  diff(left: string, right: string, options?: XmlDiffOptions): Promise<DiffCallResult>;
  /** Terminates the running comparison. */
  cancel(): void;
  dispose(): void;
}

/**
 * Single-flight short-lived Worker client for XML diff: spawns a Worker per comparison and
 * terminates it on completion, cancellation, or timeout (default 20 s).
 */
export function createDiffWorkerClient(
  spawn: () => WorkerLike,
  options: DiffWorkerClientOptions = {},
): DiffWorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DIFF_TIMEOUT_MS;
  let nextId = 1;
  let active: { finish(result: DiffCallResult): void } | null = null;

  const diff: DiffWorkerClient['diff'] = (left, right, diffOptions = {}) => {
    active?.finish({ status: 'cancelled' });
    return new Promise<DiffCallResult>((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: DiffCallResult): void => {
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
        if (!isDiffResponse(event.data) || event.data.id !== id) {
          return;
        }
        finish(
          event.data.ok
            ? { status: 'ok', result: event.data.result }
            : { status: 'error', message: event.data.error.message },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'Diff worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'Diff worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      const request: DiffRequest = {
        protocolVersion: DIFF_PROTOCOL_VERSION,
        id,
        type: 'diffXml',
        payload: { left, right, options: diffOptions },
      };
      worker.postMessage(request);
    });
  };

  return {
    diff,
    cancel: () => active?.finish({ status: 'cancelled' }),
    dispose: () => active?.finish({ status: 'cancelled' }),
  };
}
