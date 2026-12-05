import { describe, expect, it, vi } from 'vitest';
import type { WorkerErrorEventLike, WorkerLike, WorkerMessageEventLike } from './client';
import { createSchematronWorkerClient, DEFAULT_SCHEMATRON_TIMEOUT_MS } from './schematronClient';
import { SCHEMATRON_PROTOCOL_VERSION } from './schematronProtocol';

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

const schemaBytes = new TextEncoder().encode('<schema/>');

describe('createSchematronWorkerClient', () => {
  it('resolves ok for schema and instance bytes, then terminates the worker', async () => {
    const workers: FakeWorker[] = [];
    const client = createSchematronWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const p1 = client.validate(schemaBytes, new Uint8Array(), 'phase1');
    const w1 = workers[0];
    if (!w1) throw new Error('expected first worker');
    const req1 = w1.posted[0] as { id: number; protocolVersion: number; type: string };
    expect(req1.protocolVersion).toBe(SCHEMATRON_PROTOCOL_VERSION);
    expect(req1.type).toBe('validateSchematron');
    w1.emit({
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id: req1.id,
      ok: true,
      type: 'validateSchematron',
      result: { outcome: 'valid', diagnostics: [], fired: 0 },
    });
    expect(await p1).toEqual({
      status: 'ok',
      result: { outcome: 'valid', diagnostics: [], fired: 0 },
    });
    expect(w1.terminated).toBe(true);
  });

  it('ignores malformed and mismatched-id responses until matching valid response arrives', async () => {
    const worker = new FakeWorker();
    const client = createSchematronWorkerClient(() => worker);
    const promise = client.validate(schemaBytes, new Uint8Array());
    const req = worker.posted[0] as { id: number };

    worker.emit({ invalid: true });
    worker.emit({
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id: req.id + 99,
      ok: true,
      type: 'validateSchematron',
      result: { outcome: 'valid', diagnostics: [], fired: 0 },
    });
    expect(worker.terminated).toBe(false);

    worker.emit({
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id: req.id,
      ok: true,
      type: 'validateSchematron',
      result: { outcome: 'invalid', diagnostics: [], fired: 0 },
    });
    expect(await promise).toEqual({
      status: 'ok',
      result: { outcome: 'invalid', diagnostics: [], fired: 0 },
    });
    expect(worker.terminated).toBe(true);
  });

  it('defaults timeout to 10 seconds and terminates the worker on timeout', async () => {
    expect(DEFAULT_SCHEMATRON_TIMEOUT_MS).toBe(10_000);
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const client = createSchematronWorkerClient(() => worker);
    const promise = client.validate(schemaBytes, new Uint8Array());
    vi.advanceTimersByTime(9_999);
    expect(worker.terminated).toBe(false);
    vi.advanceTimersByTime(2);
    expect(await promise).toEqual({ status: 'timeout' });
    expect(worker.terminated).toBe(true);
    vi.useRealTimers();
  });

  it('terminates on cancel() and dispose(), settling as cancelled', async () => {
    const w1 = new FakeWorker();
    const client1 = createSchematronWorkerClient(() => w1);
    const p1 = client1.validate(schemaBytes, new Uint8Array());
    client1.cancel();
    expect(await p1).toEqual({ status: 'cancelled' });
    expect(w1.terminated).toBe(true);

    const w2 = new FakeWorker();
    const client2 = createSchematronWorkerClient(() => w2);
    const p2 = client2.validate(schemaBytes, new Uint8Array());
    client2.dispose();
    expect(await p2).toEqual({ status: 'cancelled' });
    expect(w2.terminated).toBe(true);
  });

  it('enforces single-flight execution by cancelling and terminating the previous worker', async () => {
    const w1 = new FakeWorker();
    const w2 = new FakeWorker();
    let count = 0;
    const client = createSchematronWorkerClient(() => (++count === 1 ? w1 : w2));

    const first = client.validate(schemaBytes, new Uint8Array());
    const second = client.validate(schemaBytes, new Uint8Array());

    expect(w1.terminated).toBe(true);
    expect(await first).toEqual({ status: 'cancelled' });
    expect(w2.terminated).toBe(false);

    const req2 = w2.posted[0] as { id: number };
    w2.emit({
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id: req2.id,
      ok: true,
      type: 'validateSchematron',
      result: { outcome: 'valid', diagnostics: [], fired: 0 },
    });
    expect(await second).toEqual({
      status: 'ok',
      result: { outcome: 'valid', diagnostics: [], fired: 0 },
    });
    expect(w2.terminated).toBe(true);
  });

  it('maps RPC errors, worker error events, and messageerror events to error results', async () => {
    const w1 = new FakeWorker();
    const c1 = createSchematronWorkerClient(() => w1);
    const p1 = c1.validate(schemaBytes, new Uint8Array());
    const req1 = w1.posted[0] as { id: number };
    w1.emit({
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id: req1.id,
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'boom' },
    });
    expect(await p1).toEqual({ status: 'error', message: 'boom' });
    expect(w1.terminated).toBe(true);

    const w2 = new FakeWorker();
    const c2 = createSchematronWorkerClient(() => w2);
    const p2 = c2.validate(schemaBytes, new Uint8Array());
    w2.emitError('worker crashed');
    expect(await p2).toEqual({ status: 'error', message: 'worker crashed' });
    expect(w2.terminated).toBe(true);

    const w3 = new FakeWorker();
    const c3 = createSchematronWorkerClient(() => w3);
    const p3 = c3.validate(schemaBytes, new Uint8Array());
    w3.emitMessageError();
    expect(await p3).toEqual({ status: 'error', message: 'Schematron worker message error' });
    expect(w3.terminated).toBe(true);
  });
});
