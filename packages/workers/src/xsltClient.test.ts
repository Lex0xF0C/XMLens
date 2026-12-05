import { describe, expect, it, vi } from 'vitest';
import type { ResourceBundle } from '@xmlens/project';
import type { WorkerErrorEventLike, WorkerLike, WorkerMessageEventLike } from './client';
import { createXsltWorkerClient, DEFAULT_XSLT_TIMEOUT_MS } from './xsltClient';
import { XSLT_PROTOCOL_VERSION } from './xsltProtocol';

class FakeWorker implements WorkerLike {
  posted: unknown[] = [];
  terminated = false;
  private msg = new Set<(e: WorkerMessageEventLike) => void>();
  private err = new Set<(e: WorkerErrorEventLike) => void>();
  private msgErr = new Set<() => void>();

  postMessage(m: unknown): void {
    this.posted.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: string, l: unknown): void {
    if (type === 'message') this.msg.add(l as (e: WorkerMessageEventLike) => void);
    if (type === 'error') this.err.add(l as (e: WorkerErrorEventLike) => void);
    if (type === 'messageerror') this.msgErr.add(l as () => void);
  }
  removeEventListener(type: string, l: unknown): void {
    if (type === 'message') this.msg.delete(l as (e: WorkerMessageEventLike) => void);
    if (type === 'error') this.err.delete(l as (e: WorkerErrorEventLike) => void);
    if (type === 'messageerror') this.msgErr.delete(l as () => void);
  }
  emit(data: unknown): void {
    for (const l of this.msg) l({ data });
  }
  emitError(message?: string): void {
    for (const l of this.err) l(message === undefined ? {} : { message });
  }
  emitMessageError(): void {
    for (const l of this.msgErr) l();
  }
}

const bundle = {
  rootUri: 'project:/main.xsl',
  entries: new Map([['project:/main.xsl', new Uint8Array()]]),
  unresolved: [],
  edges: [],
  versions: new Map(),
} as ResourceBundle;
const input = { bundle, source: new Uint8Array(), sourceUri: 'project:/a.xml' };
const okResult = { outcome: 'ok', output: '<o/>', outputMethod: 'xml', diagnostics: [] } as const;

describe('createXsltWorkerClient', () => {
  it('posts a versioned request, resolves ok, and terminates the worker', async () => {
    const worker = new FakeWorker();
    const client = createXsltWorkerClient(() => worker);
    const promise = client.transform({ ...input, params: { p: 'v' } });
    const req = worker.posted[0] as { id: number; type: string; payload: { params: unknown } };
    expect(req.type).toBe('transformXslt');
    expect(req.payload.params).toEqual({ p: 'v' });
    worker.emit({ invalid: true });
    worker.emit({
      protocolVersion: XSLT_PROTOCOL_VERSION,
      id: req.id,
      ok: true,
      type: 'transformXslt',
      result: okResult,
    });
    expect(await promise).toEqual({ status: 'ok', result: okResult });
    expect(worker.terminated).toBe(true);
  });

  it('cancels the previous run, reports worker errors, and times out', async () => {
    vi.useFakeTimers();
    try {
      const workers: FakeWorker[] = [];
      const client = createXsltWorkerClient(
        () => {
          const w = new FakeWorker();
          workers.push(w);
          return w;
        },
        { timeoutMs: 50 },
      );
      const first = client.transform(input);
      const second = client.transform(input);
      expect(await first).toEqual({ status: 'cancelled' });
      expect(workers[0]?.terminated).toBe(true);
      workers[1]?.emitError('boom');
      expect(await second).toEqual({ status: 'error', message: 'boom' });
      const third = client.transform(input);
      await vi.advanceTimersByTimeAsync(60);
      expect(await third).toEqual({ status: 'timeout' });
      expect(workers[2]?.terminated).toBe(true);
      expect(DEFAULT_XSLT_TIMEOUT_MS).toBe(30_000);
      const fourth = client.transform(input);
      client.cancel();
      expect(await fourth).toEqual({ status: 'cancelled' });
    } finally {
      vi.useRealTimers();
    }
  });
});
