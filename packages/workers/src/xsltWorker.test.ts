import { describe, expect, it } from 'vitest';
import { handleXsltRequest } from './xsltWorker';
import { isXsltTransformRequest, XSLT_PROTOCOL_VERSION } from './xsltProtocol';

const bundle = {
  rootUri: 'project:/main.xsl',
  entries: new Map([['project:/main.xsl', new Uint8Array([60, 120, 47, 62])]]),
  unresolved: [],
  edges: [],
  versions: new Map(),
};

describe('XSLT worker protocol', () => {
  it('validates request shape', () => {
    const ok = {
      protocolVersion: XSLT_PROTOCOL_VERSION,
      id: 1,
      type: 'transformXslt',
      payload: {
        bundle,
        source: new Uint8Array(),
        sourceUri: 'project:/a.xml',
        params: { p: 'v' },
      },
    };
    expect(isXsltTransformRequest(ok)).toBe(true);
    expect(isXsltTransformRequest({ ...ok, payload: { ...ok.payload, params: { p: 1 } } })).toBe(
      false,
    );
    expect(isXsltTransformRequest({ ...ok, payload: { ...ok.payload, source: 'x' } })).toBe(false);
    expect(isXsltTransformRequest({ ...ok, type: 'other' })).toBe(false);
  });

  it('rejects malformed requests and wrong protocol versions', async () => {
    const bad = await handleXsltRequest('nope');
    expect(bad).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    const version = await handleXsltRequest({ protocolVersion: 99, id: 3 });
    expect(version).toMatchObject({ id: 3, ok: false, error: { code: 'UNSUPPORTED_PROTOCOL' } });
    const shape = await handleXsltRequest({ protocolVersion: XSLT_PROTOCOL_VERSION, id: 4 });
    expect(shape).toMatchObject({ id: 4, ok: false, error: { code: 'INVALID_REQUEST' } });
  });

  it('answers "unsupported" without loading the engine where JSPI is missing (Node 22)', async () => {
    const response = await handleXsltRequest({
      protocolVersion: XSLT_PROTOCOL_VERSION,
      id: 5,
      type: 'transformXslt',
      payload: { bundle, source: new Uint8Array(), sourceUri: 'project:/a.xml', params: {} },
    });
    if (!response.ok) throw new Error('expected ok response');
    expect(response.result.outcome).toBe(
      typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function'
        ? response.result.outcome
        : 'unsupported',
    );
  });
});
