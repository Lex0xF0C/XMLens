import type {
  FormatXmlResult,
  OutlineOptions,
  WellFormednessOptions,
  WellFormednessResult,
  XmlOutlineResult,
  XmlStatsOptions,
  XmlStatsResult,
  XPathAtOffsetResult,
  XPathEvalOptions,
  XPathEvalResult,
} from '@xmlens/core';
import {
  isWorkerResponse,
  WORKER_PROTOCOL_VERSION,
  type BuildOutlineRequest,
  type CheckWellFormednessRequest,
  type ComputeXmlStatsFromBytesRequest,
  type ComputeXmlStatsRequest,
  type EvaluateXPathRequest,
  type FormatXmlRequest,
  type FormatXmlWorkerOptions,
  type GetXPathAtOffsetRequest,
  type WorkerRequest,
  type WorkerSuccessResponse,
} from './protocol';

export interface WorkerMessageEventLike {
  readonly data: unknown;
}

export interface WorkerErrorEventLike {
  readonly message?: string;
}

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: WorkerMessageEventLike) => void): void;
  addEventListener(type: 'error', listener: (event: WorkerErrorEventLike) => void): void;
  addEventListener(type: 'messageerror', listener: () => void): void;
  removeEventListener(type: 'message', listener: (event: WorkerMessageEventLike) => void): void;
  removeEventListener(type: 'error', listener: (event: WorkerErrorEventLike) => void): void;
  removeEventListener(type: 'messageerror', listener: () => void): void;
}

export type WorkerCallResult =
  | { readonly status: 'ok'; readonly result: WellFormednessResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export type WorkerFormatCallResult =
  | { readonly status: 'ok'; readonly result: FormatXmlResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export type WorkerXPathCallResult =
  | { readonly status: 'ok'; readonly result: XPathAtOffsetResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export type WorkerStatsCallResult =
  | { readonly status: 'ok'; readonly result: XmlStatsResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export type WorkerOutlineCallResult =
  | { readonly status: 'ok'; readonly result: XmlOutlineResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export type WorkerXPathEvalCallResult =
  | { readonly status: 'ok'; readonly result: XPathEvalResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

export interface WorkerFormatCallOptions {
  readonly timeoutMs?: number;
}

export interface WorkerCheckCallOptions {
  readonly timeoutMs?: number;
}

export interface WorkerXPathCallOptions {
  readonly timeoutMs?: number;
}

export interface WorkerAnalysisCallOptions {
  readonly timeoutMs?: number;
}

export interface WellFormednessWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface XPathWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface AnalysisWorkerClientOptions {
  readonly timeoutMs?: number;
}

export interface WellFormednessWorkerClient {
  check(
    xml: string,
    options?: WellFormednessOptions,
    callOptions?: WorkerCheckCallOptions,
  ): Promise<WorkerCallResult>;
  format(
    text: string,
    options?: FormatXmlWorkerOptions,
    callOptions?: WorkerFormatCallOptions,
  ): Promise<WorkerFormatCallResult>;
  cancel(): void;
  dispose(): void;
}

export interface XPathWorkerClient {
  getXPathAtOffset(
    xml: string,
    offset: number,
    callOptions?: WorkerXPathCallOptions,
  ): Promise<WorkerXPathCallResult>;
  cancel(): void;
  dispose(): void;
}

export interface XPathQueryWorkerClient {
  evaluate(
    xml: string,
    expression: string,
    options?: XPathEvalOptions,
    callOptions?: WorkerXPathCallOptions,
  ): Promise<WorkerXPathEvalCallResult>;
  cancel(): void;
  dispose(): void;
}

export interface AnalysisWorkerClient {
  computeStats(
    xml: string,
    options?: XmlStatsOptions,
    callOptions?: WorkerAnalysisCallOptions,
  ): Promise<WorkerStatsCallResult>;
  /**
   * Streaming statistics over raw bytes (Huge tier). The bytes are structured-cloned into the
   * worker (the caller keeps its copy) and decoded chunk by chunk there.
   */
  computeStatsFromBytes(
    bytes: Uint8Array,
    encoding: string,
    options?: XmlStatsOptions,
    callOptions?: WorkerAnalysisCallOptions,
  ): Promise<WorkerStatsCallResult>;
  buildOutline(
    xml: string,
    options?: OutlineOptions,
    callOptions?: WorkerAnalysisCallOptions,
  ): Promise<WorkerOutlineCallResult>;
  cancel(): void;
  dispose(): void;
}

const DEFAULT_TIMEOUT_MS = 5000;
export const DEFAULT_FORMAT_TIMEOUT_MS = 15_000;
export const DEFAULT_ANALYSIS_TIMEOUT_MS = 10_000;
/** Per-request budget for Large/Huge tier documents (`ADR-0017` decision 5). */
export const LARGE_TIER_TIMEOUT_MS = 30_000;

interface WorkerResultByType {
  readonly checkWellFormedness: WellFormednessResult;
  readonly formatXml: FormatXmlResult;
  readonly getXPathAtOffset: XPathAtOffsetResult;
  readonly computeXmlStats: XmlStatsResult;
  readonly computeXmlStatsFromBytes: XmlStatsResult;
  readonly buildOutline: XmlOutlineResult;
  readonly evaluateXPath: XPathEvalResult;
}

type RpcOutcome<TResult> =
  | { readonly status: 'ok'; readonly result: TResult }
  | { readonly status: 'cancelled' }
  | { readonly status: 'timeout' }
  | { readonly status: 'error'; readonly message: string };

interface SingleFlightRpcRunner {
  send<TKind extends keyof WorkerResultByType>(
    expectedType: TKind,
    buildRequest: (id: number) => Extract<WorkerRequest, { type: TKind }>,
    overrideTimeoutMs?: number,
  ): Promise<RpcOutcome<WorkerResultByType[TKind]>>;
  cancel(): void;
  dispose(): void;
}

function createSingleFlightRpcRunner(
  spawnWorker: () => WorkerLike,
  defaultTimeoutMs: number,
): SingleFlightRpcRunner {
  const baseTimeoutMs = Math.max(1, defaultTimeoutMs);

  let worker: WorkerLike | null = null;
  let nextRequestId = 1;
  let disposed = false;

  interface PendingRequest {
    readonly expectedType: WorkerSuccessResponse['type'];
    readonly id: number;
    readonly timer: ReturnType<typeof setTimeout>;
    readonly resolve: (value: RpcOutcome<WorkerSuccessResponse['result']>) => void;
  }

  let pending: PendingRequest | null = null;

  const detachAndTerminateWorker = (): void => {
    if (!worker) {
      return;
    }
    worker.removeEventListener('message', onMessage);
    worker.removeEventListener('error', onError);
    worker.removeEventListener('messageerror', onMessageError);
    worker.terminate();
    worker = null;
  };

  const settlePendingFailure = (
    expectedId: number,
    outcome:
      | { readonly status: 'cancelled' }
      | { readonly status: 'timeout' }
      | { readonly status: 'error'; readonly message: string },
  ): void => {
    if (!pending || pending.id !== expectedId) {
      return;
    }
    const current = pending;
    pending = null;
    clearTimeout(current.timer);
    current.resolve(outcome);
  };

  const onMessage = (event: WorkerMessageEventLike): void => {
    if (!isWorkerResponse(event.data)) {
      return;
    }
    // Ignore stale responses whose request id does not match the active request.
    if (!pending || event.data.id !== pending.id) {
      return;
    }
    if (!event.data.ok) {
      settlePendingFailure(event.data.id, { status: 'error', message: event.data.error.message });
      return;
    }

    const current = pending;
    if (event.data.type === current.expectedType) {
      pending = null;
      clearTimeout(current.timer);
      current.resolve({ status: 'ok', result: event.data.result });
      return;
    }

    settlePendingFailure(event.data.id, {
      status: 'error',
      message: 'Mismatched worker response type.',
    });
  };

  const onError = (event: WorkerErrorEventLike): void => {
    const activeId = pending?.id;
    detachAndTerminateWorker();
    if (activeId !== undefined) {
      settlePendingFailure(activeId, {
        status: 'error',
        message: event.message || 'Worker execution failed.',
      });
    }
  };

  const onMessageError = (): void => {
    const activeId = pending?.id;
    detachAndTerminateWorker();
    if (activeId !== undefined) {
      settlePendingFailure(activeId, {
        status: 'error',
        message: 'Worker returned an unserializable message.',
      });
    }
  };

  const ensureWorker = (): WorkerLike => {
    if (worker) {
      return worker;
    }
    const spawned = spawnWorker();
    spawned.addEventListener('message', onMessage);
    spawned.addEventListener('error', onError);
    spawned.addEventListener('messageerror', onMessageError);
    worker = spawned;
    return spawned;
  };

  const cancelActiveRequest = (): void => {
    if (!pending) {
      return;
    }
    const active = pending;
    pending = null;
    clearTimeout(active.timer);
    // Cancel in-flight work by terminating the worker; the next request respawns a fresh one.
    detachAndTerminateWorker();
    active.resolve({ status: 'cancelled' });
  };

  const sendRequest = <TKind extends keyof WorkerResultByType>(
    expectedType: TKind,
    buildRequest: (id: number) => Extract<WorkerRequest, { type: TKind }>,
    overrideTimeoutMs?: number,
  ): Promise<RpcOutcome<WorkerResultByType[TKind]>> => {
    if (disposed) {
      return Promise.resolve({ status: 'cancelled' });
    }

    if (pending) {
      cancelActiveRequest();
    }

    const id = nextRequestId++;
    const effectiveTimeoutMs = Math.max(1, overrideTimeoutMs ?? baseTimeoutMs);
    const request = buildRequest(id);

    return new Promise<RpcOutcome<WorkerResultByType[TKind]>>((resolve) => {
      const timer = setTimeout(() => {
        if (!pending || pending.id !== id) {
          return;
        }
        detachAndTerminateWorker();
        settlePendingFailure(id, { status: 'timeout' });
      }, effectiveTimeoutMs);

      pending = {
        expectedType,
        id,
        timer,
        resolve: resolve as (value: RpcOutcome<WorkerSuccessResponse['result']>) => void,
      };

      try {
        const activeWorker = ensureWorker();
        activeWorker.postMessage(request);
      } catch (err: unknown) {
        detachAndTerminateWorker();
        settlePendingFailure(id, {
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  };

  return {
    send: sendRequest,

    cancel(): void {
      cancelActiveRequest();
    },

    dispose(): void {
      disposed = true;
      cancelActiveRequest();
      detachAndTerminateWorker();
    },
  };
}

/**
 * Creates a main-thread RPC client for well-formedness checks and XML formatting with request-id
 * matching, cancellation (terminating and respawning the worker), and timeout enforcement.
 */
export function createWellFormednessWorkerClient(
  spawnWorker: () => WorkerLike,
  clientOptions?: WellFormednessWorkerClientOptions,
): WellFormednessWorkerClient {
  const runner = createSingleFlightRpcRunner(
    spawnWorker,
    clientOptions?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  return {
    check(
      xml: string,
      options?: WellFormednessOptions,
      callOptions?: WorkerCheckCallOptions,
    ): Promise<WorkerCallResult> {
      const payload: { readonly xml: string; readonly options?: WellFormednessOptions } =
        options !== undefined ? { xml, options } : { xml };
      return runner.send(
        'checkWellFormedness',
        (id): CheckWellFormednessRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'checkWellFormedness',
          payload,
        }),
        callOptions?.timeoutMs,
      );
    },

    format(
      text: string,
      options?: FormatXmlWorkerOptions,
      callOptions?: WorkerFormatCallOptions,
    ): Promise<WorkerFormatCallResult> {
      const payload: { readonly text: string; readonly options?: FormatXmlWorkerOptions } =
        options !== undefined ? { text, options } : { text };
      return runner.send(
        'formatXml',
        (id): FormatXmlRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'formatXml',
          payload,
        }),
        callOptions?.timeoutMs ?? DEFAULT_FORMAT_TIMEOUT_MS,
      );
    },

    cancel(): void {
      runner.cancel();
    },

    dispose(): void {
      runner.dispose();
    },
  };
}

/**
 * Creates a dedicated RPC client for cursor XPath lookups so frequent cursor movement
 * cancels only stale XPath lookups without interrupting in-flight well-formedness or format jobs.
 */
export function createXPathWorkerClient(
  spawnWorker: () => WorkerLike,
  clientOptions?: XPathWorkerClientOptions,
): XPathWorkerClient {
  const runner = createSingleFlightRpcRunner(
    spawnWorker,
    clientOptions?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  return {
    getXPathAtOffset(
      xml: string,
      offset: number,
      callOptions?: WorkerXPathCallOptions,
    ): Promise<WorkerXPathCallResult> {
      return runner.send(
        'getXPathAtOffset',
        (id): GetXPathAtOffsetRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'getXPathAtOffset',
          payload: { xml, offset },
        }),
        callOptions?.timeoutMs,
      );
    },

    cancel(): void {
      runner.cancel();
    },

    dispose(): void {
      runner.dispose();
    },
  };
}

/**
 * Creates a dedicated single-flight RPC client for structural XML stats and outline computation
 * so background visualization analysis never cancels in-flight well-formedness, format, or cursor XPath requests.
 */
export function createAnalysisWorkerClient(
  spawnWorker: () => WorkerLike,
  clientOptions?: AnalysisWorkerClientOptions,
): AnalysisWorkerClient {
  const runner = createSingleFlightRpcRunner(
    spawnWorker,
    clientOptions?.timeoutMs ?? DEFAULT_ANALYSIS_TIMEOUT_MS,
  );

  return {
    computeStats(
      xml: string,
      options?: XmlStatsOptions,
      callOptions?: WorkerAnalysisCallOptions,
    ): Promise<WorkerStatsCallResult> {
      const payload: { readonly xml: string; readonly options?: XmlStatsOptions } =
        options !== undefined ? { xml, options } : { xml };
      return runner.send(
        'computeXmlStats',
        (id): ComputeXmlStatsRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'computeXmlStats',
          payload,
        }),
        callOptions?.timeoutMs,
      );
    },

    computeStatsFromBytes(
      bytes: Uint8Array,
      encoding: string,
      options?: XmlStatsOptions,
      callOptions?: WorkerAnalysisCallOptions,
    ): Promise<WorkerStatsCallResult> {
      const payload: ComputeXmlStatsFromBytesRequest['payload'] =
        options !== undefined ? { bytes, encoding, options } : { bytes, encoding };
      return runner.send(
        'computeXmlStatsFromBytes',
        (id): ComputeXmlStatsFromBytesRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'computeXmlStatsFromBytes',
          payload,
        }),
        callOptions?.timeoutMs ?? LARGE_TIER_TIMEOUT_MS,
      );
    },

    buildOutline(
      xml: string,
      options?: OutlineOptions,
      callOptions?: WorkerAnalysisCallOptions,
    ): Promise<WorkerOutlineCallResult> {
      const payload: { readonly xml: string; readonly options?: OutlineOptions } =
        options !== undefined ? { xml, options } : { xml };
      return runner.send(
        'buildOutline',
        (id): BuildOutlineRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'buildOutline',
          payload,
        }),
        callOptions?.timeoutMs,
      );
    },

    cancel(): void {
      runner.cancel();
    },

    dispose(): void {
      runner.dispose();
    },
  };
}

/** Default client-side budget for user-run XPath queries (the worker is terminated on expiry). */
export const DEFAULT_XPATH_QUERY_TIMEOUT_MS = 10_000;

/**
 * Creates a dedicated single-flight client for user-run XPath 1.0 queries. Cancelling or timing
 * out terminates the worker, so a runaway expression can never block the UI.
 */
export function createXPathQueryWorkerClient(
  spawnWorker: () => WorkerLike,
  clientOptions?: XPathWorkerClientOptions,
): XPathQueryWorkerClient {
  const runner = createSingleFlightRpcRunner(
    spawnWorker,
    clientOptions?.timeoutMs ?? DEFAULT_XPATH_QUERY_TIMEOUT_MS,
  );
  return {
    evaluate(
      xml: string,
      expression: string,
      options?: XPathEvalOptions,
      callOptions?: WorkerXPathCallOptions,
    ): Promise<WorkerXPathEvalCallResult> {
      const payload: {
        readonly xml: string;
        readonly expression: string;
        readonly options?: XPathEvalOptions;
      } = options !== undefined ? { xml, expression, options } : { xml, expression };
      return runner.send(
        'evaluateXPath',
        (id): EvaluateXPathRequest => ({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          id,
          type: 'evaluateXPath',
          payload,
        }),
        callOptions?.timeoutMs,
      );
    },
    cancel(): void {
      runner.cancel();
    },
    dispose(): void {
      runner.dispose();
    },
  };
}
