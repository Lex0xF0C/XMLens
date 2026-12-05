import { describe, expect, it, vi } from 'vitest';
import type { ResourceBundle } from '@xmlens/project';
import type { WorkerErrorEventLike, WorkerLike, WorkerMessageEventLike } from './client';
import { createDtdWorkerClient, DEFAULT_DTD_TIMEOUT_MS } from './dtdClient';
import { DTD_PROTOCOL_VERSION } from './dtdProtocol';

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

const dtdBytes = new TextEncoder().encode('<!ELEMENT r EMPTY>');
const bundle = {
  rootUri: 'project:/a.dtd',
  entries: new Map([['project:/a.dtd', dtdBytes]]),
  unresolved: [],
  edges: [],
  versions: new Map(),
} as ResourceBundle;

describe('createDtdWorkerClient', () => {
  it('resolves ok for raw DTD bytes and ResourceBundles, then terminates the worker', async () => {
    const workers: FakeWorker[] = [];
    const client = createDtdWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const p1 = client.validate(dtdBytes, new Uint8Array(), 'untitled:1', 'a.dtd');
    const w1 = workers[0];
    if (!w1) throw new Error('expected first worker');
    const req1 = w1.posted[0] as { id: number; protocolVersion: number; type: string };
    expect(req1.protocolVersion).toBe(DTD_PROTOCOL_VERSION);
    expect(req1.type).toBe('validateDtd');
    w1.emit({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: req1.id,
      ok: true,
      type: 'validateDtd',
      result: { outcome: 'valid', diagnostics: [] },
    });
    expect(await p1).toEqual({ status: 'ok', result: { outcome: 'valid', diagnostics: [] } });
    expect(w1.terminated).toBe(true);

    const p2 = client.validate(bundle, new Uint8Array(), 'untitled:2');
    const w2 = workers[1];
    if (!w2) throw new Error('expected second worker');
    const req2 = w2.posted[0] as { id: number };
    w2.emit({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: req2.id,
      ok: true,
      type: 'validateDtd',
      result: { outcome: 'valid', diagnostics: [] },
    });
    expect(await p2).toEqual({ status: 'ok', result: { outcome: 'valid', diagnostics: [] } });
    expect(w2.terminated).toBe(true);
  });

  it('ignores malformed and mismatched-id responses until matching valid response arrives', async () => {
    const worker = new FakeWorker();
    const client = createDtdWorkerClient(() => worker);
    const promise = client.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    const req = worker.posted[0] as { id: number };

    worker.emit({ invalid: true });
    worker.emit({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: req.id + 99,
      ok: true,
      type: 'validateDtd',
      result: { outcome: 'valid', diagnostics: [] },
    });
    expect(worker.terminated).toBe(false);

    worker.emit({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: req.id,
      ok: true,
      type: 'validateDtd',
      result: { outcome: 'invalid', diagnostics: [] },
    });
    expect(await promise).toEqual({
      status: 'ok',
      result: { outcome: 'invalid', diagnostics: [] },
    });
    expect(worker.terminated).toBe(true);
  });

  it('defaults timeout to 10 seconds and terminates the worker on timeout', async () => {
    expect(DEFAULT_DTD_TIMEOUT_MS).toBe(10_000);
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const client = createDtdWorkerClient(() => worker);
    const promise = client.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    vi.advanceTimersByTime(9_999);
    expect(worker.terminated).toBe(false);
    vi.advanceTimersByTime(2);
    expect(await promise).toEqual({ status: 'timeout' });
    expect(worker.terminated).toBe(true);
    vi.useRealTimers();
  });

  it('terminates on cancel() and dispose(), settling as cancelled', async () => {
    const w1 = new FakeWorker();
    const client1 = createDtdWorkerClient(() => w1);
    const p1 = client1.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    client1.cancel();
    expect(await p1).toEqual({ status: 'cancelled' });
    expect(w1.terminated).toBe(true);

    const w2 = new FakeWorker();
    const client2 = createDtdWorkerClient(() => w2);
    const p2 = client2.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    client2.dispose();
    expect(await p2).toEqual({ status: 'cancelled' });
    expect(w2.terminated).toBe(true);
  });

  it('enforces single-flight execution by cancelling and terminating the previous worker', async () => {
    const w1 = new FakeWorker();
    const w2 = new FakeWorker();
    let count = 0;
    const client = createDtdWorkerClient(() => (++count === 1 ? w1 : w2));

    const first = client.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    const second = client.validate(dtdBytes, new Uint8Array(), 'untitled:2');

    expect(w1.terminated).toBe(true);
    expect(await first).toEqual({ status: 'cancelled' });
    expect(w2.terminated).toBe(false);

    const req2 = w2.posted[0] as { id: number };
    w2.emit({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: req2.id,
      ok: true,
      type: 'validateDtd',
      result: { outcome: 'valid', diagnostics: [] },
    });
    expect(await second).toEqual({ status: 'ok', result: { outcome: 'valid', diagnostics: [] } });
    expect(w2.terminated).toBe(true);
  });

  it('maps RPC errors, worker error events, and messageerror events to error results', async () => {
    const w1 = new FakeWorker();
    const c1 = createDtdWorkerClient(() => w1);
    const p1 = c1.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    const req1 = w1.posted[0] as { id: number };
    w1.emit({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: req1.id,
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'boom' },
    });
    expect(await p1).toEqual({ status: 'error', message: 'boom' });
    expect(w1.terminated).toBe(true);

    const w2 = new FakeWorker();
    const c2 = createDtdWorkerClient(() => w2);
    const p2 = c2.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    w2.emitError('worker crashed');
    expect(await p2).toEqual({ status: 'error', message: 'worker crashed' });
    expect(w2.terminated).toBe(true);

    const w3 = new FakeWorker();
    const c3 = createDtdWorkerClient(() => w3);
    const p3 = c3.validate(dtdBytes, new Uint8Array(), 'untitled:1');
    w3.emitMessageError();
    expect(await p3).toEqual({ status: 'error', message: 'DTD worker message error' });
    expect(w3.terminated).toBe(true);
  });
});
