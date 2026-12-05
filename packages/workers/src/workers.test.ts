import { describe, expect, it } from 'vitest';
import {
  createAnalysisWorkerClient,
  createWellFormednessWorkerClient,
  createXPathQueryWorkerClient,
  createXPathWorkerClient,
  DEFAULT_ANALYSIS_TIMEOUT_MS,
  DEFAULT_FORMAT_TIMEOUT_MS,
  handleWorkerRequest,
  isWorkerResponse,
  WORKER_PROTOCOL_VERSION,
  type WorkerErrorEventLike,
  type WorkerLike,
  type WorkerMessageEventLike,
} from './index';

class FakeWorker implements WorkerLike {
  readonly postedMessages: unknown[] = [];
  terminated = false;
  private readonly messageListeners = new Set<(event: WorkerMessageEventLike) => void>();
  private readonly errorListeners = new Set<(event: WorkerErrorEventLike) => void>();
  private readonly messageErrorListeners = new Set<() => void>();

  postMessage(message: unknown): void {
    this.postedMessages.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(type: 'message', listener: (event: WorkerMessageEventLike) => void): void;
  addEventListener(type: 'error', listener: (event: WorkerErrorEventLike) => void): void;
  addEventListener(type: 'messageerror', listener: () => void): void;
  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener:
      | ((event: WorkerMessageEventLike) => void)
      | ((event: WorkerErrorEventLike) => void)
      | (() => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.add(listener as (event: WorkerMessageEventLike) => void);
    } else if (type === 'error') {
      this.errorListeners.add(listener as (event: WorkerErrorEventLike) => void);
    } else {
      this.messageErrorListeners.add(listener as () => void);
    }
  }

  removeEventListener(type: 'message', listener: (event: WorkerMessageEventLike) => void): void;
  removeEventListener(type: 'error', listener: (event: WorkerErrorEventLike) => void): void;
  removeEventListener(type: 'messageerror', listener: () => void): void;
  removeEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener:
      | ((event: WorkerMessageEventLike) => void)
      | ((event: WorkerErrorEventLike) => void)
      | (() => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.delete(listener as (event: WorkerMessageEventLike) => void);
    } else if (type === 'error') {
      this.errorListeners.delete(listener as (event: WorkerErrorEventLike) => void);
    } else {
      this.messageErrorListeners.delete(listener as () => void);
    }
  }

  emitMessage(data: unknown): void {
    for (const listener of this.messageListeners) {
      listener({ data });
    }
  }

  emitError(message: string): void {
    for (const listener of this.errorListeners) {
      listener({ message });
    }
  }

  emitMessageError(): void {
    for (const listener of this.messageErrorListeners) {
      listener();
    }
  }
}

describe('worker protocol and handler', () => {
  it('rejects non-object requests and unsupported protocol versions', () => {
    const nonObject = handleWorkerRequest(null);
    expect(nonObject.ok).toBe(false);
    if (!nonObject.ok) {
      expect(nonObject.error.code).toBe('INVALID_REQUEST');
    }

    const badVersion = handleWorkerRequest({
      protocolVersion: 99,
      id: 4,
      type: 'checkWellFormedness',
      payload: { xml: '<a/>' },
    });
    expect(badVersion.ok).toBe(false);
    expect(badVersion.id).toBe(4);
    if (!badVersion.ok) {
      expect(badVersion.error.code).toBe('UNSUPPORTED_PROTOCOL');
    }
  });

  it('rejects invalid ids, unknown types, and non-string payloads', () => {
    const badId = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: -2,
      type: 'checkWellFormedness',
      payload: { xml: '<a/>' },
    });
    expect(badId.ok).toBe(false);
    if (!badId.ok) {
      expect(badId.error.code).toBe('INVALID_REQUEST');
    }

    const badPayload = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 1,
      type: 'checkWellFormedness',
      payload: { xml: 123 },
    });
    expect(badPayload.ok).toBe(false);
    if (!badPayload.ok) {
      expect(badPayload.error.code).toBe('INVALID_REQUEST');
    }
  });

  it('runs checkWellFormedness for valid, malformed, and external-DTD inputs and forwards options', () => {
    const validRes = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 1,
      type: 'checkWellFormedness',
      payload: { xml: '<root><child/></root>' },
    });
    expect(validRes.ok).toBe(true);
    expect(isWorkerResponse(validRes)).toBe(true);
    if (validRes.ok && validRes.type === 'checkWellFormedness') {
      expect(validRes.result.wellFormed).toBe(true);
      expect(validRes.result.rootElement).toBe('root');
      expect(validRes.result.elementCount).toBe(2);
    }

    const badRes = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 2,
      type: 'checkWellFormedness',
      payload: { xml: '<root><a></b></root>', options: { maxDiagnostics: 1 } },
    });
    expect(badRes.ok).toBe(true);
    if (badRes.ok && badRes.type === 'checkWellFormedness') {
      expect(badRes.result.wellFormed).toBe(false);
      expect(badRes.result.diagnostics).toHaveLength(1);
      expect(badRes.result.truncatedDiagnostics).toBe(true);
    }

    const extEntityRes = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 3,
      type: 'checkWellFormedness',
      payload: { xml: '<!DOCTYPE doc SYSTEM "example.dtd"><doc>&ext;</doc>' },
    });
    expect(extEntityRes.ok).toBe(true);
    if (extEntityRes.ok && extEntityRes.type === 'checkWellFormedness') {
      expect(extEntityRes.result.wellFormed).toBe(true);
      expect(extEntityRes.result.diagnostics.map((d) => d.code)).toContain(
        'XML_UNDECLARED_EXTERNAL_ENTITY',
      );
    }
  });

  it('validates response shapes in isWorkerResponse', () => {
    expect(isWorkerResponse(null)).toBe(false);
    expect(isWorkerResponse({ protocolVersion: 999, id: 1, ok: true })).toBe(false);
    expect(
      isWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 1,
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'boom' },
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 2,
        ok: true,
        type: 'formatXml',
        result: {
          ok: true,
          formatted: '<a>\n  <b/>\n</a>',
          changed: true,
          diagnostics: [],
          elementCount: 2,
          rootElement: 'a',
          truncatedDiagnostics: false,
        },
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 3,
        ok: true,
        type: 'formatXml',
        result: { ok: 'yes' },
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 4,
        ok: true,
        type: 'unknownType',
        result: {},
      }),
    ).toBe(false);
  });

  it('handles formatXml requests and strictly validates formatXml payloads and options', () => {
    const validFormat = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 10,
      type: 'formatXml',
      payload: {
        text: '<a><b/></a>',
        options: { indentStyle: 'spaces-4' },
      },
    });
    expect(validFormat.ok).toBe(true);
    expect(isWorkerResponse(validFormat)).toBe(true);
    if (validFormat.ok && validFormat.type === 'formatXml') {
      expect(validFormat.result.ok).toBe(true);
      if (validFormat.result.ok) {
        expect(validFormat.result.formatted).toBe('<a>\n    <b/>\n</a>');
        expect(validFormat.result.changed).toBe(true);
      }
    }

    const overflowFormat = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 11,
      type: 'formatXml',
      payload: {
        text: '<a><b/></a>',
        options: { indentStyle: 'spaces-2', maxOutputChars: 8 },
      },
    });
    expect(overflowFormat.ok).toBe(true);
    if (overflowFormat.ok && overflowFormat.type === 'formatXml') {
      expect(overflowFormat.result.ok).toBe(false);
      expect(overflowFormat.result.diagnostics.map((d) => d.code)).toContain(
        'XML_FORMAT_OUTPUT_TOO_LARGE',
      );
    }

    const badPayloads: readonly unknown[] = [
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 12,
        type: 'formatXml',
        payload: { text: 42 },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 13,
        type: 'formatXml',
        payload: { text: '<a/>', options: null },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 14,
        type: 'formatXml',
        payload: { text: '<a/>', options: ['spaces-2'] },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 15,
        type: 'formatXml',
        payload: { text: '<a/>', options: { indentStyle: 'spaces-8' } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 16,
        type: 'formatXml',
        payload: { text: '<a/>', options: { maxOutputChars: -1 } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 17,
        type: 'formatXml',
        payload: { text: '<a/>', options: { maxOutputChars: Number.NaN } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 18,
        type: 'formatXml',
        payload: { text: '<a/>', options: { maxOutputChars: '100' } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 19,
        type: 'formatXml',
        payload: { text: '<a/>', options: { assumedEncoding: 123 } },
      },
    ];

    for (const rawReq of badPayloads) {
      const res = handleWorkerRequest(rawReq);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('INVALID_REQUEST');
      }
    }
  });

  it('handles evaluateXPath requests and strictly validates payloads', () => {
    const res = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 40,
      type: 'evaluateXPath',
      payload: {
        xml: '<a xmlns:p="urn:p"><p:b/><p:b/></a>',
        expression: 'count(//q:b)',
        options: { namespaces: { q: 'urn:p' } },
      },
    });
    expect(isWorkerResponse(res)).toBe(true);
    expect(res).toMatchObject({
      ok: true,
      type: 'evaluateXPath',
      result: { ok: true, kind: 'number', value: 2 },
    });

    const failing = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 41,
      type: 'evaluateXPath',
      payload: { xml: '<a/>', expression: '//[' },
    });
    expect(failing).toMatchObject({ ok: true, result: { ok: false, code: 'XPATH_SYNTAX' } });

    const badPayloads: readonly unknown[] = [
      { type: 'evaluateXPath', payload: { xml: 1, expression: '/a' } },
      { type: 'evaluateXPath', payload: { xml: '<a/>', expression: 2 } },
      { type: 'evaluateXPath', payload: { xml: '<a/>', expression: '/a', options: 'x' } },
      {
        type: 'evaluateXPath',
        payload: { xml: '<a/>', expression: '/a', options: { namespaces: { p: 1 } } },
      },
      {
        type: 'evaluateXPath',
        payload: { xml: '<a/>', expression: '/a', options: { maxOps: 0 } },
      },
    ];
    for (const bad of badPayloads) {
      const r = handleWorkerRequest({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 42,
        ...(bad as Record<string, unknown>),
      });
      expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    }
  });

  it('terminates the XPath query worker when a query is cancelled', async () => {
    const workers: FakeWorker[] = [];
    const client = createXPathQueryWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });
    const pending = client.evaluate('<a/>', '/a');
    client.cancel();
    await expect(pending).resolves.toEqual({ status: 'cancelled' });
    expect(requireWorker(workers, 0).terminated).toBe(true);
    client.dispose();
  });

  it('handles getXPathAtOffset requests and strictly validates payloads', () => {
    const xml = '<root><a><b/></a></root>';
    const validRes = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 20,
      type: 'getXPathAtOffset',
      payload: { xml, offset: xml.indexOf('<b/>') + 1 },
    });
    expect(validRes.ok).toBe(true);
    expect(isWorkerResponse(validRes)).toBe(true);
    if (validRes.ok && validRes.type === 'getXPathAtOffset') {
      expect(validRes.result).toMatchObject({
        ok: true,
        xpath: '/Q{}root[1]/Q{}a[1]/Q{}b[1]',
        breadcrumb: 'root › a › b',
      });
    }

    const badPayloads: readonly unknown[] = [
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 21,
        type: 'getXPathAtOffset',
        payload: { xml: 123, offset: 0 },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 22,
        type: 'getXPathAtOffset',
        payload: { xml: '<a/>', offset: '0' },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 23,
        type: 'getXPathAtOffset',
        payload: { xml: '<a/>', offset: Number.NaN },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 24,
        type: 'getXPathAtOffset',
        payload: { xml: '<a/>', offset: Number.POSITIVE_INFINITY },
      },
    ];

    for (const rawReq of badPayloads) {
      const res = handleWorkerRequest(rawReq);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('INVALID_REQUEST');
      }
    }
  });

  it('handles computeXmlStats and buildOutline requests and strictly validates payloads and options', () => {
    const xml = '<root xmlns="urn:test"><a><b id="1">hi</b></a></root>';
    const statsRes = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 30,
      type: 'computeXmlStats',
      payload: { xml, options: { maxElements: 10, topHotspots: 2 } },
    });
    expect(statsRes.ok).toBe(true);
    expect(isWorkerResponse(statsRes)).toBe(true);
    if (statsRes.ok && statsRes.type === 'computeXmlStats') {
      expect(statsRes.result.status).toBe('ok');
      if (statsRes.result.status === 'ok') {
        expect(statsRes.result.elementCount).toBe(3);
        expect(statsRes.result.sizeHotspots).toHaveLength(2);
      }
    }

    const outlineRes = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 31,
      type: 'buildOutline',
      payload: { xml, options: { maxNodes: 10 } },
    });
    expect(outlineRes.ok).toBe(true);
    expect(isWorkerResponse(outlineRes)).toBe(true);
    if (outlineRes.ok && outlineRes.type === 'buildOutline') {
      expect(outlineRes.result.status).toBe('ok');
      if (outlineRes.result.status === 'ok') {
        expect(outlineRes.result.nodes).toHaveLength(3);
        expect(outlineRes.result.nodes[0]?.namespaceURI).toBe('urn:test');
      }
    }

    expect(
      isWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 32,
        ok: true,
        type: 'computeXmlStats',
        result: { status: 'invalid-status' },
      }),
    ).toBe(false);

    const badPayloads: readonly unknown[] = [
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 33,
        type: 'computeXmlStats',
        payload: { xml: 123 },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 34,
        type: 'computeXmlStats',
        payload: { xml: '<a/>', options: null },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 35,
        type: 'computeXmlStats',
        payload: { xml: '<a/>', options: { maxElements: 0 } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 36,
        type: 'computeXmlStats',
        payload: { xml: '<a/>', options: { topHotspots: -1 } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 37,
        type: 'computeXmlStats',
        payload: { xml: '<a/>', options: { assumedEncoding: 42 } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 38,
        type: 'buildOutline',
        payload: { xml: null },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 39,
        type: 'buildOutline',
        payload: { xml: '<a/>', options: [] },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 40,
        type: 'buildOutline',
        payload: { xml: '<a/>', options: { maxNodes: 0 } },
      },
      {
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id: 41,
        type: 'buildOutline',
        payload: { xml: '<a/>', options: { assumedEncoding: 99 } },
      },
    ];

    for (const rawReq of badPayloads) {
      const res = handleWorkerRequest(rawReq);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('INVALID_REQUEST');
      }
    }
  });
});

function requireWorker(workers: readonly FakeWorker[], index: number): FakeWorker {
  const worker = workers[index];
  if (!worker) {
    throw new Error(`Expected worker at index ${index}`);
  }
  return worker;
}

describe('createWellFormednessWorkerClient', () => {
  it('reuses a single worker across sequential checks and ignores stale response ids', async () => {
    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const firstPromise = client.check('<a/>');
    expect(workers).toHaveLength(1);
    const worker = requireWorker(workers, 0);
    expect(worker.postedMessages).toHaveLength(1);

    // Emit a stale response with a mismatched id; active request should wait.
    worker.emitMessage({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 999,
      ok: true,
      type: 'checkWellFormedness',
      result: {
        wellFormed: false,
        diagnostics: [],
        elementCount: 0,
        truncatedDiagnostics: false,
      },
    });

    const firstReq = worker.postedMessages[0];
    worker.emitMessage(handleWorkerRequest(firstReq));
    const firstOutcome = await firstPromise;
    expect(firstOutcome.status).toBe('ok');
    if (firstOutcome.status === 'ok') {
      expect(firstOutcome.result.rootElement).toBe('a');
    }

    const secondPromise = client.check('<b/>');
    expect(workers).toHaveLength(1);
    worker.emitMessage(handleWorkerRequest(worker.postedMessages[1]));
    const secondOutcome = await secondPromise;
    expect(secondOutcome.status).toBe('ok');
    if (secondOutcome.status === 'ok') {
      expect(secondOutcome.result.rootElement).toBe('b');
    }

    client.dispose();
  });

  it('cancels an active request, terminates the worker, and respawns on next check', async () => {
    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const first = client.check('<a/>');
    expect(workers).toHaveLength(1);
    const firstWorker = requireWorker(workers, 0);
    client.cancel();
    expect(firstWorker.terminated).toBe(true);
    expect(await first).toEqual({ status: 'cancelled' });

    const second = client.check('<c/>');
    expect(workers).toHaveLength(2);
    const secondWorker = requireWorker(workers, 1);
    expect(secondWorker.terminated).toBe(false);
    secondWorker.emitMessage(handleWorkerRequest(secondWorker.postedMessages[0]));
    const outcome = await second;
    expect(outcome.status).toBe('ok');
    if (outcome.status === 'ok') {
      expect(outcome.result.rootElement).toBe('c');
    }

    client.dispose();
  });

  it('cancels the previous request when a new check supersedes it', async () => {
    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const first = client.check('<first/>');
    const second = client.check('<second/>');

    expect(workers).toHaveLength(2);
    expect(requireWorker(workers, 0).terminated).toBe(true);
    expect(await first).toEqual({ status: 'cancelled' });

    const secondWorker = requireWorker(workers, 1);
    secondWorker.emitMessage(handleWorkerRequest(secondWorker.postedMessages[0]));
    const outcome = await second;
    expect(outcome.status).toBe('ok');
    if (outcome.status === 'ok') {
      expect(outcome.result.rootElement).toBe('second');
    }

    client.dispose();
  });

  it('terminates the worker on timeout and respawns a fresh worker for subsequent checks', async () => {
    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(
      () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      { timeoutMs: 25 },
    );

    const timedOut = await client.check('<slow/>');
    expect(timedOut).toEqual({ status: 'timeout' });
    expect(workers).toHaveLength(1);
    expect(requireWorker(workers, 0).terminated).toBe(true);

    const recovered = client.check('<fast/>');
    expect(workers).toHaveLength(2);
    const secondWorker = requireWorker(workers, 1);
    secondWorker.emitMessage(handleWorkerRequest(secondWorker.postedMessages[0]));
    const okOutcome = await recovered;
    expect(okOutcome.status).toBe('ok');

    client.dispose();
  });

  it('handles worker error and messageerror events cleanly', async () => {
    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const errPromise = client.check('<a/>');
    const firstWorker = requireWorker(workers, 0);
    firstWorker.emitError('Simulated worker crash');
    expect(firstWorker.terminated).toBe(true);
    expect(await errPromise).toEqual({
      status: 'error',
      message: 'Simulated worker crash',
    });

    const msgErrPromise = client.check('<b/>');
    expect(workers).toHaveLength(2);
    const secondWorker = requireWorker(workers, 1);
    secondWorker.emitMessageError();
    expect(secondWorker.terminated).toBe(true);
    const msgErrOutcome = await msgErrPromise;
    expect(msgErrOutcome.status).toBe('error');

    client.dispose();
    expect(await client.check('<c/>')).toEqual({ status: 'cancelled' });
    expect(await client.format('<c/>')).toEqual({ status: 'cancelled' });
  });

  it('runs formatXml over RPC, exports 15s default timeout, and shares cancellation with check', async () => {
    expect(DEFAULT_FORMAT_TIMEOUT_MS).toBe(15_000);

    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const formatPromise = client.format('<a><b/></a>', { indentStyle: 'tab' });
    expect(workers).toHaveLength(1);
    const worker0 = requireWorker(workers, 0);
    worker0.emitMessage(handleWorkerRequest(worker0.postedMessages[0]));
    const formatOutcome = await formatPromise;
    expect(formatOutcome.status).toBe('ok');
    if (formatOutcome.status === 'ok') {
      expect(formatOutcome.result.ok).toBe(true);
      if (formatOutcome.result.ok) {
        expect(formatOutcome.result.formatted).toBe('<a>\n\t<b/>\n</a>');
      }
    }

    // Double-clicking Format cancels the earlier format request.
    const firstFormat = client.format('<a><first/></a>');
    const secondFormat = client.format('<a><second/></a>');
    expect(workers).toHaveLength(2);
    expect(requireWorker(workers, 0).terminated).toBe(true);
    expect(await firstFormat).toEqual({ status: 'cancelled' });

    // A subsequent check() cancels an in-flight format(), and a format() cancels an in-flight check().
    const supersededCheck = client.check('<still-running/>');
    expect(workers).toHaveLength(3);
    expect(requireWorker(workers, 1).terminated).toBe(true);
    expect(await secondFormat).toEqual({ status: 'cancelled' });

    const finalFormat = client.format('<a><final/></a>');
    expect(workers).toHaveLength(4);
    expect(requireWorker(workers, 2).terminated).toBe(true);
    expect(await supersededCheck).toEqual({ status: 'cancelled' });

    const worker3 = requireWorker(workers, 3);
    worker3.emitMessage(handleWorkerRequest(worker3.postedMessages[0]));
    const finalOutcome = await finalFormat;
    expect(finalOutcome.status).toBe('ok');

    client.dispose();
  });

  it('terminates the worker on format timeout and respawns a fresh worker', async () => {
    const workers: FakeWorker[] = [];
    const client = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const timedOut = await client.format('<slow/>', undefined, { timeoutMs: 25 });
    expect(timedOut).toEqual({ status: 'timeout' });
    expect(workers).toHaveLength(1);
    expect(requireWorker(workers, 0).terminated).toBe(true);

    const recovered = client.format('<a><fast/></a>');
    expect(workers).toHaveLength(2);
    const secondWorker = requireWorker(workers, 1);
    secondWorker.emitMessage(handleWorkerRequest(secondWorker.postedMessages[0]));
    const okOutcome = await recovered;
    expect(okOutcome.status).toBe('ok');

    client.dispose();
  });
});

describe('createXPathWorkerClient', () => {
  it('resolves XPath lookups independently without cancelling in-flight check/format requests', async () => {
    const checkWorkers: FakeWorker[] = [];
    const xpathWorkers: FakeWorker[] = [];

    const wfClient = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      checkWorkers.push(w);
      return w;
    });
    const xpathClient = createXPathWorkerClient(() => {
      const w = new FakeWorker();
      xpathWorkers.push(w);
      return w;
    });

    const xml = '<root><a>hi</a></root>';
    const checkPromise = wfClient.check(xml);
    const firstXPath = xpathClient.getXPathAtOffset(xml, 1);
    const secondXPath = xpathClient.getXPathAtOffset(xml, xml.indexOf('hi'));

    // Superseding XPath terminates only the XPath worker, leaving checkWorker untouched.
    expect(checkWorkers).toHaveLength(1);
    expect(requireWorker(checkWorkers, 0).terminated).toBe(false);
    expect(xpathWorkers).toHaveLength(2);
    expect(requireWorker(xpathWorkers, 0).terminated).toBe(true);
    expect(await firstXPath).toEqual({ status: 'cancelled' });

    const activeXPathWorker = requireWorker(xpathWorkers, 1);
    activeXPathWorker.emitMessage(handleWorkerRequest(activeXPathWorker.postedMessages[0]));
    const xpathOutcome = await secondXPath;
    expect(xpathOutcome.status).toBe('ok');
    if (xpathOutcome.status === 'ok' && xpathOutcome.result.ok) {
      expect(xpathOutcome.result.breadcrumb).toBe('root › a');
    }

    const activeCheckWorker = requireWorker(checkWorkers, 0);
    activeCheckWorker.emitMessage(handleWorkerRequest(activeCheckWorker.postedMessages[0]));
    const checkOutcome = await checkPromise;
    expect(checkOutcome.status).toBe('ok');

    wfClient.dispose();
    xpathClient.dispose();
    expect(await xpathClient.getXPathAtOffset(xml, 1)).toEqual({ status: 'cancelled' });
  });

  it('terminates on XPath timeout and respawns on subsequent requests', async () => {
    const workers: FakeWorker[] = [];
    const client = createXPathWorkerClient(
      () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      { timeoutMs: 25 },
    );

    expect(await client.getXPathAtOffset('<a/>', 1)).toEqual({ status: 'timeout' });
    expect(workers).toHaveLength(1);
    expect(requireWorker(workers, 0).terminated).toBe(true);

    const recovered = client.getXPathAtOffset('<a>hi</a>', 4);
    expect(workers).toHaveLength(2);
    const worker1 = requireWorker(workers, 1);
    worker1.emitMessage(handleWorkerRequest(worker1.postedMessages[0]));
    const outcome = await recovered;
    expect(outcome.status).toBe('ok');

    client.dispose();
  });
});

describe('createAnalysisWorkerClient', () => {
  it('runs computeStats and buildOutline independently without cancelling check/format or XPath workers', async () => {
    expect(DEFAULT_ANALYSIS_TIMEOUT_MS).toBe(10_000);

    const checkWorkers: FakeWorker[] = [];
    const xpathWorkers: FakeWorker[] = [];
    const analysisWorkers: FakeWorker[] = [];

    const wfClient = createWellFormednessWorkerClient(() => {
      const w = new FakeWorker();
      checkWorkers.push(w);
      return w;
    });
    const xpathClient = createXPathWorkerClient(() => {
      const w = new FakeWorker();
      xpathWorkers.push(w);
      return w;
    });
    const analysisClient = createAnalysisWorkerClient(() => {
      const w = new FakeWorker();
      analysisWorkers.push(w);
      return w;
    });

    const xml = '<root><a>hi</a></root>';
    const checkPromise = wfClient.check(xml);
    const xpathPromise = xpathClient.getXPathAtOffset(xml, 10);
    const statsPromise = analysisClient.computeStats(xml);

    // A subsequent buildOutline on analysisClient supersedes only the analysis worker.
    const outlinePromise = analysisClient.buildOutline(xml);
    expect(checkWorkers).toHaveLength(1);
    expect(requireWorker(checkWorkers, 0).terminated).toBe(false);
    expect(xpathWorkers).toHaveLength(1);
    expect(requireWorker(xpathWorkers, 0).terminated).toBe(false);
    expect(analysisWorkers).toHaveLength(2);
    expect(requireWorker(analysisWorkers, 0).terminated).toBe(true);
    expect(await statsPromise).toEqual({ status: 'cancelled' });

    const activeAnalysisWorker = requireWorker(analysisWorkers, 1);
    activeAnalysisWorker.emitMessage(handleWorkerRequest(activeAnalysisWorker.postedMessages[0]));
    const outlineOutcome = await outlinePromise;
    expect(outlineOutcome.status).toBe('ok');
    if (outlineOutcome.status === 'ok' && outlineOutcome.result.status === 'ok') {
      expect(outlineOutcome.result.nodes).toHaveLength(2);
    }

    const statsAgainPromise = analysisClient.computeStats(xml);
    expect(analysisWorkers).toHaveLength(2);
    activeAnalysisWorker.emitMessage(handleWorkerRequest(activeAnalysisWorker.postedMessages[1]));
    const statsOutcome = await statsAgainPromise;
    expect(statsOutcome.status).toBe('ok');
    if (statsOutcome.status === 'ok' && statsOutcome.result.status === 'ok') {
      expect(statsOutcome.result.elementCount).toBe(2);
    }

    requireWorker(checkWorkers, 0).emitMessage(
      handleWorkerRequest(requireWorker(checkWorkers, 0).postedMessages[0]),
    );
    requireWorker(xpathWorkers, 0).emitMessage(
      handleWorkerRequest(requireWorker(xpathWorkers, 0).postedMessages[0]),
    );
    expect((await checkPromise).status).toBe('ok');
    expect((await xpathPromise).status).toBe('ok');

    wfClient.dispose();
    xpathClient.dispose();
    analysisClient.dispose();
    expect(await analysisClient.computeStats(xml)).toEqual({ status: 'cancelled' });
    expect(await analysisClient.buildOutline(xml)).toEqual({ status: 'cancelled' });
  });

  it('terminates on timeout and respawns cleanly on subsequent analysis calls', async () => {
    const workers: FakeWorker[] = [];
    const client = createAnalysisWorkerClient(
      () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      { timeoutMs: 25 },
    );

    expect(await client.computeStats('<a/>')).toEqual({ status: 'timeout' });
    expect(workers).toHaveLength(1);
    expect(requireWorker(workers, 0).terminated).toBe(true);

    const recovered = client.buildOutline('<a/>');
    expect(workers).toHaveLength(2);
    const worker1 = requireWorker(workers, 1);
    worker1.emitMessage(handleWorkerRequest(worker1.postedMessages[0]));
    const outcome = await recovered;
    expect(outcome.status).toBe('ok');

    client.dispose();
  });
});

describe('computeXmlStatsFromBytes', () => {
  const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

  it('streams statistics identical to the whole-string request across chunk boundaries', () => {
    const body = '<r>' + '<a k="日本語">テキスト𠮷</a>'.repeat(120_000) + '</r>';
    const bytes = encode(body);
    expect(bytes.byteLength).toBeGreaterThan(2 * 1024 * 1024);
    const whole = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 1,
      type: 'computeXmlStats',
      payload: { xml: body, options: { topHotspots: 0 } },
    });
    const streamed = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 2,
      type: 'computeXmlStatsFromBytes',
      payload: { bytes, encoding: 'UTF-8', options: { topHotspots: 0 } },
    });
    expect(whole.ok && streamed.ok).toBe(true);
    if (whole.ok && streamed.ok) {
      expect(streamed.type).toBe('computeXmlStatsFromBytes');
      expect(streamed.result).toEqual(whole.result);
      expect(isWorkerResponse(streamed)).toBe(true);
    }
  });

  it('decodes UTF-16LE and strips the BOM', () => {
    const text = '<r><a/></r>';
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < text.length; i += 1) {
      bytes[2 + i * 2] = text.charCodeAt(i);
    }
    const res = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 3,
      type: 'computeXmlStatsFromBytes',
      payload: { bytes, encoding: 'UTF-16LE' },
    });
    expect(res.ok).toBe(true);
    if (res.ok && res.result && 'status' in res.result) {
      expect(res.result.status).toBe('ok');
    }
  });

  it('rejects invalid payloads and surfaces undecodable bytes as an internal error', () => {
    const base = {
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 4,
      type: 'computeXmlStatsFromBytes',
    };
    const badBytes = handleWorkerRequest({ ...base, payload: { bytes: 'x', encoding: 'UTF-8' } });
    expect(badBytes.ok).toBe(false);
    const badEncoding = handleWorkerRequest({
      ...base,
      payload: { bytes: encode('<a/>'), encoding: 'not-an-encoding' },
    });
    expect(badEncoding.ok).toBe(false);
    if (!badEncoding.ok) {
      expect(badEncoding.error.code).toBe('INVALID_REQUEST');
    }
    const undecodable = handleWorkerRequest({
      ...base,
      payload: { bytes: new Uint8Array([0x3c, 0x61, 0xff, 0xfe, 0x2f, 0x3e]), encoding: 'UTF-8' },
    });
    expect(undecodable.ok).toBe(false);
    if (!undecodable.ok) {
      expect(undecodable.error.code).toBe('INTERNAL_ERROR');
    }
  });

  it('reports malformed streamed input as not-well-formed', () => {
    const res = handleWorkerRequest({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      id: 5,
      type: 'computeXmlStatsFromBytes',
      payload: { bytes: encode('<a><b></a>'), encoding: 'UTF-8' },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.result).toMatchObject({ status: 'not-well-formed' });
    }
  });
});

describe('computeXmlStatsFromBytes element cap', () => {
  it('counts past 500,000 elements unless the caller sets maxElements', () => {
    const bytes = new TextEncoder().encode(`<r>${'<a/>'.repeat(500_050)}</r>`);
    const req = (id: number, options?: { maxElements: number }) =>
      handleWorkerRequest({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        id,
        type: 'computeXmlStatsFromBytes',
        payload: { bytes, encoding: 'UTF-8', ...(options ? { options } : {}) },
      });
    const full = req(1);
    expect(full.ok && full.result).toMatchObject({
      status: 'ok',
      elementCount: 500_051,
      truncated: false,
    });
    const capped = req(2, { maxElements: 1000 });
    expect(capped.ok && capped.result).toMatchObject({ truncated: true, elementCount: 1000 });
  });
});
