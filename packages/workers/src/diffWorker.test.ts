import { describe, expect, it } from 'vitest';
import { handleDiffRequest } from './diffWorker';
import { DIFF_PROTOCOL_VERSION, isDiffRequest } from './diffProtocol';

const request = (left: string, right: string) => ({
  protocolVersion: DIFF_PROTOCOL_VERSION,
  id: 7,
  type: 'diffXml',
  payload: { left, right, options: {} },
});

describe('diff worker', () => {
  it('diffs and answers with the matching id', () => {
    const r = handleDiffRequest(request('<a x="1"/>', '<a x="2"/>'));
    if (!r.ok || !r.result.ok) throw new Error('expected a diff result');
    expect(r.id).toBe(7);
    expect(r.result.differences).toHaveLength(1);
  });

  it('reports not-well-formed input as a result, not an error', () => {
    const r = handleDiffRequest(request('<a>', '<a/>'));
    expect(r).toMatchObject({ ok: true, result: { ok: false, side: 'left' } });
  });

  it('rejects malformed requests and unknown protocol versions', () => {
    expect(handleDiffRequest('x')).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    expect(handleDiffRequest({ protocolVersion: 2, id: 1 })).toMatchObject({
      ok: false,
      error: { code: 'UNSUPPORTED_PROTOCOL' },
    });
    expect(isDiffRequest({ ...request('a', 'b'), payload: { left: 1 } })).toBe(false);
  });
});
