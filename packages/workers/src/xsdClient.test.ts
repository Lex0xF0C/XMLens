import { describe, expect, it, vi } from 'vitest';
import type { ResourceBundle } from '@xmlens/project';
import type { WorkerErrorEventLike, WorkerLike, WorkerMessageEventLike } from './client';
import { createXsdWorkerClient } from './xsdClient';
import { XSD_PROTOCOL_VERSION } from './xsdProtocol';

class FakeWorker implements WorkerLike {
  posted: unknown[] = [];
  terminated = false;
  private msg = new Set<(e: WorkerMessageEventLike) => void>();
  postMessage(m: unknown): void {
    this.posted.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: string, l: unknown): void {
    if (type === 'message') this.msg.add(l as (e: WorkerMessageEventLike) => void);
  }
  removeEventListener(type: string, l: unknown): void {
    if (type === 'message') this.msg.delete(l as (e: WorkerMessageEventLike) => void);
  }
  emit(data: unknown): void {
    for (const l of this.msg) l({ data });
  }
  // keep the error type referenced for the interface contract
  readonly _e?: WorkerErrorEventLike;
}

const bundle = {
  rootUri: 'project:/a.xsd',
  entries: new Map(),
  unresolved: [],
  edges: [],
  versions: new Map(),
} as ResourceBundle;

describe('createXsdWorkerClient', () => {
  it('resolves ok and terminates the worker', async () => {
    const worker = new FakeWorker();
    const client = createXsdWorkerClient(() => worker);
    const promise = client.validate(bundle, new Uint8Array(), 'untitled:1');
    const req = worker.posted[0] as { id: number };
    worker.emit({
      protocolVersion: XSD_PROTOCOL_VERSION,
      id: req.id,
      ok: true,
      type: 'validateXsd',
      result: { outcome: 'valid', diagnostics: [] },
    });
    expect(await promise).toEqual({ status: 'ok', result: { outcome: 'valid', diagnostics: [] } });
    expect(worker.terminated).toBe(true);
  });

  it('terminates the worker on timeout', async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const client = createXsdWorkerClient(() => worker, { timeoutMs: 50 });
    const promise = client.validate(bundle, new Uint8Array(), 'untitled:1');
    vi.advanceTimersByTime(60);
    expect(await promise).toEqual({ status: 'timeout' });
    expect(worker.terminated).toBe(true);
    vi.useRealTimers();
  });

  it('cancel terminates and reports cancelled', async () => {
    const worker = new FakeWorker();
    const client = createXsdWorkerClient(() => worker);
    const promise = client.validate(bundle, new Uint8Array(), 'untitled:1');
    client.cancel();
    expect(await promise).toEqual({ status: 'cancelled' });
    expect(worker.terminated).toBe(true);
  });
});
