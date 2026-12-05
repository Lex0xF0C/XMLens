import { buildOutline, getXPathAtOffset } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import { computeOutlineSourceSignature, type TabOutlineState } from './outline/outlineTreeModel';
import {
  resolveCursorXPathFromOutline,
  shouldDiscardAsyncXPathResult,
  xpathStatusFromOutlineResult,
  xpathStatusFromWorkerOutcome,
} from './xpathCursor';

const SAMPLE_XML = [
  '\uFEFF<akn:akomaNtoso xmlns:akn="urn:oasis:names:tc:legaldocml:ns:akn:3.0">',
  '  <akn:act>',
  '    <akn:body>',
  '      <akn:article eId="art_1"><akn:num>第一条</akn:num></akn:article>',
  '      <akn:article eId="art_2"><akn:num>第二条</akn:num></akn:article>',
  '    </akn:body>',
  '  </akn:act>',
  '</akn:akomaNtoso>',
].join('\n');

describe('xpathCursor helpers', () => {
  it('discards stale or composing XPath responses when epoch, text, offset, or isComposing changes', () => {
    const base = {
      requestEpoch: 3,
      currentEpoch: 3,
      sentText: '<a><b/></a>',
      sentOffset: 5,
      currentText: '<a><b/></a>',
      currentOffset: 5,
      isComposing: false,
    };

    expect(shouldDiscardAsyncXPathResult(base)).toBe(false);
    expect(shouldDiscardAsyncXPathResult({ ...base, isComposing: true })).toBe(true);
    expect(shouldDiscardAsyncXPathResult({ ...base, currentEpoch: 4 })).toBe(true);
    expect(shouldDiscardAsyncXPathResult({ ...base, currentText: '<a><c/></a>' })).toBe(true);
    expect(shouldDiscardAsyncXPathResult({ ...base, currentOffset: 6 })).toBe(true);
  });

  it('maps worker and outline XPath outcomes to path or none status state', () => {
    expect(xpathStatusFromWorkerOutcome({ status: 'cancelled' })).toEqual({ kind: 'none' });
    expect(xpathStatusFromWorkerOutcome({ status: 'timeout' })).toEqual({ kind: 'none' });
    expect(xpathStatusFromWorkerOutcome({ status: 'error', message: 'boom' })).toEqual({
      kind: 'none',
    });
    expect(
      xpathStatusFromWorkerOutcome({
        status: 'ok',
        result: { ok: false, reason: 'not-well-formed' },
      }),
    ).toEqual({ kind: 'none' });
    expect(
      xpathStatusFromWorkerOutcome({
        status: 'ok',
        result: { ok: true, segments: [], xpath: '', breadcrumb: '' },
      }),
    ).toEqual({ kind: 'none' });
    expect(
      xpathStatusFromWorkerOutcome({
        status: 'ok',
        result: {
          ok: true,
          segments: [
            {
              qname: 'root',
              localName: 'root',
              namespaceURI: '',
              index: 1,
              siblingCount: 1,
              start: 0,
              end: 13,
            },
          ],
          xpath: '/Q{}root[1]',
          breadcrumb: 'root',
        },
      }),
    ).toEqual({ kind: 'path', breadcrumb: 'root', xpath: '/Q{}root[1]' });

    expect(
      xpathStatusFromOutlineResult({
        ok: true,
        segments: [],
        xpath: '',
        breadcrumb: '',
      }),
    ).toEqual({ kind: 'none' });
  });

  it('uses getXPathFromOutline only when outline is ok, text signature matches, and not composing', () => {
    const built = buildOutline(SAMPLE_XML);
    if (built.status !== 'ok' || built.truncated) {
      throw new Error('Expected non-truncated outline');
    }
    const okState: TabOutlineState = {
      kind: 'ok',
      nodes: built.nodes,
      maxDepth: built.maxDepth,
      truncated: false,
    };
    const sig = computeOutlineSourceSignature(SAMPLE_XML);
    const offset = SAMPLE_XML.indexOf('第二条');

    const fastHit = resolveCursorXPathFromOutline({
      outlineState: okState,
      outlineSourceSignature: sig,
      currentText: SAMPLE_XML,
      currentOffset: offset,
      isComposing: false,
    });
    expect(fastHit).toEqual({
      usedOutline: true,
      status: {
        kind: 'path',
        breadcrumb: 'akn:akomaNtoso › akn:act › akn:body › akn:article[2] › akn:num',
        xpath:
          '/Q{urn:oasis:names:tc:legaldocml:ns:akn:3.0}akomaNtoso[1]/Q{urn:oasis:names:tc:legaldocml:ns:akn:3.0}act[1]/Q{urn:oasis:names:tc:legaldocml:ns:akn:3.0}body[1]/Q{urn:oasis:names:tc:legaldocml:ns:akn:3.0}article[2]/Q{urn:oasis:names:tc:legaldocml:ns:akn:3.0}num[1]',
      },
    });

    // Truncated outline MUST fall back because maxNodes drops trailing siblings/descendants.
    const truncatedBuilt = buildOutline(SAMPLE_XML, { maxNodes: 4 });
    if (truncatedBuilt.status !== 'ok' || !truncatedBuilt.truncated) {
      throw new Error('Expected truncated outline');
    }
    expect(
      resolveCursorXPathFromOutline({
        outlineState: {
          kind: 'truncated',
          nodes: truncatedBuilt.nodes,
          maxDepth: truncatedBuilt.maxDepth,
          truncated: true,
        },
        outlineSourceSignature: sig,
        currentText: SAMPLE_XML,
        currentOffset: offset,
        isComposing: false,
      }),
    ).toEqual({ usedOutline: false, fallbackReason: 'truncated' });

    // Modified text or missing signature falls back.
    expect(
      resolveCursorXPathFromOutline({
        outlineState: okState,
        outlineSourceSignature: sig,
        currentText: SAMPLE_XML.replace('第二条', '第三条'),
        currentOffset: offset,
        isComposing: false,
      }),
    ).toEqual({ usedOutline: false, fallbackReason: 'text-mismatch' });
    expect(
      resolveCursorXPathFromOutline({
        outlineState: okState,
        outlineSourceSignature: null,
        currentText: SAMPLE_XML,
        currentOffset: offset,
        isComposing: false,
      }),
    ).toEqual({ usedOutline: false, fallbackReason: 'text-mismatch' });

    // Non-ok outline states fall back.
    for (const nonReadyState of [
      { kind: 'empty' },
      { kind: 'not-well-formed' },
      { kind: 'too-large', limitMb: 1 },
      { kind: 'timeout' },
      { kind: 'error', detail: 'err' },
    ] satisfies readonly TabOutlineState[]) {
      expect(
        resolveCursorXPathFromOutline({
          outlineState: nonReadyState,
          outlineSourceSignature: sig,
          currentText: SAMPLE_XML,
          currentOffset: offset,
          isComposing: false,
        }),
      ).toEqual({ usedOutline: false, fallbackReason: 'not-ready' });
    }

    // Active IME composition falls back / stays deferred.
    expect(
      resolveCursorXPathFromOutline({
        outlineState: okState,
        outlineSourceSignature: sig,
        currentText: SAMPLE_XML,
        currentOffset: offset,
        isComposing: true,
      }),
    ).toEqual({ usedOutline: false, fallbackReason: 'composing' });
  });

  it('produces identical XPathStatusState between outline fast path and getXPathAtOffset fallback', () => {
    const built = buildOutline(SAMPLE_XML);
    if (built.status !== 'ok' || built.truncated) {
      throw new Error('Expected non-truncated outline');
    }
    const okState: TabOutlineState = {
      kind: 'ok',
      nodes: built.nodes,
      maxDepth: built.maxDepth,
      truncated: false,
    };
    const sig = computeOutlineSourceSignature(SAMPLE_XML);
    const offsets = [
      0,
      SAMPLE_XML.indexOf('<akn:akomaNtoso') + 1,
      SAMPLE_XML.indexOf('第一条'),
      SAMPLE_XML.indexOf('</akn:article>'),
      SAMPLE_XML.indexOf('第二条') + 1,
      SAMPLE_XML.length,
    ];

    for (const offset of offsets) {
      const fast = resolveCursorXPathFromOutline({
        outlineState: okState,
        outlineSourceSignature: sig,
        currentText: SAMPLE_XML,
        currentOffset: offset,
        isComposing: false,
      });
      expect(fast.usedOutline).toBe(true);
      if (!fast.usedOutline) {
        continue;
      }
      const fallback = xpathStatusFromWorkerOutcome({
        status: 'ok',
        result: getXPathAtOffset(SAMPLE_XML, offset),
      });
      expect(fast.status).toEqual(fallback);
    }
  });
});
