import type { ReadZipResult, ZipInputFile } from '@xmlens/project';
import type { WorkerLike } from './client';
import {
  isZipResponse,
  ZIP_PROTOCOL_VERSION,
  type ZipRequest,
  type ZipResponse,
} from './zipProtocol';

export const DEFAULT_ZIP_TIMEOUT_MS = 60_000;

export type ZipCallResult<T> =
  | { readonly status: 'ok'; readonly value: T }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface ZipWorkerClient {
  read(bytes: Uint8Array): Promise<ZipCallResult<ReadZipResult>>;
  write(files: readonly ZipInputFile[]): Promise<ZipCallResult<Uint8Array>>;
  cancel(): void;
  dispose(): void;
}

/** Single-flight short-lived Worker client for ZIP import/export (terminated per call). */
export function createZipWorkerClient(
  spawn: () => WorkerLike,
  options: { readonly timeoutMs?: number } = {},
): ZipWorkerClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_ZIP_TIMEOUT_MS;
  let nextId = 1;
  let active: { cancel(): void } | null = null;

  const call = <T>(
    build: (id: number) => ZipRequest,
    pick: (data: Extract<ZipResponse, { ok: true }>) => T | undefined,
  ): Promise<ZipCallResult<T>> => {
    active?.cancel();
    return new Promise((resolve) => {
      const id = nextId++;
      const worker = spawn();
      let settled = false;
      const finish = (result: ZipCallResult<T>): void => {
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
        if (!isZipResponse(event.data) || event.data.id !== id) return;
        if (!event.data.ok) {
          finish({ status: 'error', message: event.data.error.message });
          return;
        }
        const value = pick(event.data);
        finish(
          value === undefined
            ? { status: 'error', message: 'Unexpected ZIP worker response' }
            : { status: 'ok', value },
        );
      };
      const onError = (event: { readonly message?: string }): void =>
        finish({ status: 'error', message: event.message ?? 'ZIP worker error' });
      const onMessageError = (): void =>
        finish({ status: 'error', message: 'ZIP worker message error' });
      const timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
      active = handle;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      worker.postMessage(build(id));
    });
  };

  return {
    read: (bytes) =>
      call<ReadZipResult>(
        (id) => ({
          protocolVersion: ZIP_PROTOCOL_VERSION,
          id,
          type: 'readZip',
          payload: { bytes },
        }),
        (r) => (r.type === 'readZip' ? r.result : undefined),
      ),
    write: (files) =>
      call<Uint8Array>(
        (id) => ({
          protocolVersion: ZIP_PROTOCOL_VERSION,
          id,
          type: 'writeZip',
          payload: { files },
        }),
        (r) => (r.type === 'writeZip' ? r.bytes : undefined),
      ),
    cancel: () => active?.cancel(),
    dispose: () => active?.cancel(),
  };
}
