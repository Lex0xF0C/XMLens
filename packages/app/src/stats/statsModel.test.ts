import { computeXmlStats } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import {
  applyStatsResultToEntry,
  createInitialTabStatsEntry,
  getStatsData,
  shouldDiscardAsyncStatsResult,
  sliceStatsRows,
  STATS_TABLE_DEFAULT_LIMIT,
  statsStateFromValidationStatus,
  statsStateFromWorkerOutcome,
} from './statsModel';
import { createStatsStore } from './statsStore';

const SAMPLE_XML = [
  '<root xmlns="urn:example" xmlns:x="urn:extra">',
  '  <!-- header comment -->',
  '  <meta><title x:lang="en">Doc</title></meta>',
  '  <body>',
  '    <p id="p1">One</p>',
  '    <p id="p2">Two</p>',
  '  </body>',
  '</root>',
].join('\n');

function computeSampleData() {
  const res = computeXmlStats(SAMPLE_XML);
  if (res.status !== 'ok') {
    throw new Error('Expected sample XML to be well-formed');
  }
  return res;
}

describe('statsModel', () => {
  it('maps worker and validation outcomes across all 7 stats status kinds', () => {
    expect(statsStateFromWorkerOutcome({ status: 'cancelled' })).toBeNull();
    expect(statsStateFromWorkerOutcome({ status: 'timeout' })).toEqual({ kind: 'timeout' });
    expect(statsStateFromWorkerOutcome({ status: 'error', message: 'boom' })).toEqual({
      kind: 'error',
      detail: 'boom',
    });
    expect(statsStateFromWorkerOutcome({ status: 'ok', result: { status: 'empty' } })).toEqual({
      kind: 'empty',
    });
    expect(
      statsStateFromWorkerOutcome({
        status: 'ok',
        result: { status: 'not-well-formed', diagnostics: [] },
      }),
    ).toEqual({ kind: 'not-well-formed' });

    const sample = computeSampleData();
    expect(statsStateFromWorkerOutcome({ status: 'ok', result: sample })).toEqual({
      kind: 'ok',
      data: sample,
      truncated: false,
    });

    const truncatedRes = computeXmlStats(SAMPLE_XML, { maxElements: 2 });
    expect(truncatedRes.status).toBe('ok');
    if (truncatedRes.status === 'ok') {
      expect(truncatedRes.truncated).toBe(true);
      expect(statsStateFromWorkerOutcome({ status: 'ok', result: truncatedRes })).toEqual({
        kind: 'truncated',
        data: truncatedRes,
        truncated: true,
      });
    }

    expect(statsStateFromValidationStatus({ kind: 'empty' })).toEqual({ kind: 'empty' });
    expect(statsStateFromValidationStatus({ kind: 'too-large', limitMb: 1 })).toEqual({
      kind: 'too-large',
      limitMb: 1,
    });
    expect(statsStateFromValidationStatus({ kind: 'worker-timeout' })).toEqual({
      kind: 'timeout',
    });
    expect(statsStateFromValidationStatus({ kind: 'worker-error', detail: 'crash' })).toEqual({
      kind: 'error',
      detail: 'crash',
    });
    expect(statsStateFromValidationStatus({ kind: 'read-error', detail: 'io' })).toEqual({
      kind: 'error',
      detail: 'io',
    });
    expect(
      statsStateFromValidationStatus({
        kind: 'decode-error',
        failureReason: 'decode-error',
        encoding: 'UTF-8',
        diagnostics: [],
      }),
    ).toEqual({ kind: 'error' });
    expect(
      statsStateFromValidationStatus({
        kind: 'format-failed',
        reason: 'output-too-large',
        diagnostics: [],
      }),
    ).toEqual({ kind: 'too-large', limitMb: 1 });
    expect(
      statsStateFromValidationStatus({
        kind: 'format-failed',
        reason: 'internal-error',
        detail: 'bad',
        diagnostics: [],
      }),
    ).toEqual({ kind: 'error', detail: 'bad' });
    expect(
      statsStateFromValidationStatus({
        kind: 'checked',
        result: {
          wellFormed: false,
          diagnostics: [],
          elementCount: 0,
          truncatedDiagnostics: false,
        },
      }),
    ).toEqual({ kind: 'not-well-formed' });
    expect(
      statsStateFromValidationStatus({
        kind: 'checked',
        result: { wellFormed: true, diagnostics: [], elementCount: 1, truncatedDiagnostics: false },
      }),
    ).toBeNull();
  });

  it('discards stale epoch, modified text, or composing stats results', () => {
    expect(
      shouldDiscardAsyncStatsResult({
        requestEpoch: 1,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: false,
      }),
    ).toBe(true);
    expect(
      shouldDiscardAsyncStatsResult({
        requestEpoch: 2,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<b/>',
        isComposing: false,
      }),
    ).toBe(true);
    expect(
      shouldDiscardAsyncStatsResult({
        requestEpoch: 2,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: true,
      }),
    ).toBe(true);
    expect(
      shouldDiscardAsyncStatsResult({
        requestEpoch: 2,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: false,
      }),
    ).toBe(false);
  });

  it('slices long tables to 20 rows by default and expands when showAll is true', () => {
    const items = Array.from({ length: 25 }, (_, index) => index + 1);
    const collapsed = sliceStatsRows(items, false);
    expect(collapsed.totalCount).toBe(25);
    expect(collapsed.canToggle).toBe(true);
    expect(collapsed.isLimited).toBe(true);
    expect(collapsed.visibleRows).toHaveLength(STATS_TABLE_DEFAULT_LIMIT);
    expect(collapsed.visibleRows[0]).toBe(1);
    expect(collapsed.visibleRows[STATS_TABLE_DEFAULT_LIMIT - 1]).toBe(STATS_TABLE_DEFAULT_LIMIT);

    const expanded = sliceStatsRows(items, true);
    expect(expanded.canToggle).toBe(true);
    expect(expanded.isLimited).toBe(false);
    expect(expanded.visibleRows).toHaveLength(25);

    const shortList = sliceStatsRows([1, 2, 3], false);
    expect(shortList.canToggle).toBe(false);
    expect(shortList.isLimited).toBe(false);
    expect(shortList.visibleRows).toEqual([1, 2, 3]);
  });

  it('extracts stats data only for ok and truncated states', () => {
    const initial = createInitialTabStatsEntry();
    expect(getStatsData(initial.statsState)).toBeNull();
    const sample = computeSampleData();
    const okEntry = applyStatsResultToEntry(initial, {
      kind: 'ok',
      data: sample,
      truncated: false,
    });
    expect(okEntry.isLoading).toBe(false);
    expect(getStatsData(okEntry.statsState)).toBe(sample);
  });
});

describe('statsStore (signals)', () => {
  it('maintains per-tab stats signals independently across tab switches and removals', () => {
    const store = createStatsStore({ initialTabId: 'tab-1', initialLocale: 'en' });
    const sample = computeSampleData();

    const epoch = store.beginRequest('tab-1');
    expect(epoch).toBe(1);
    expect(store.activeEntry.value.isLoading).toBe(true);

    store.applyWorkerOutcome('tab-1', { status: 'ok', result: sample });
    expect(store.activeStatsState.value.kind).toBe('ok');
    expect(store.activeEntry.value.isLoading).toBe(false);

    // Switch to tab-2 and record not-well-formed without disturbing tab-1 stats.
    store.setActiveDocTab('tab-2');
    expect(store.activeStatsState.value.kind).toBe('empty');
    store.applyValidationStatus('tab-2', {
      kind: 'checked',
      result: { wellFormed: false, diagnostics: [], elementCount: 0, truncatedDiagnostics: false },
    });
    expect(store.activeStatsState.value.kind).toBe('not-well-formed');

    // Switch back to tab-1 -> tab-1 stats remain intact.
    store.setActiveDocTab('tab-1');
    expect(store.activeStatsState.value.kind).toBe('ok');
    const activeData = getStatsData(store.activeStatsState.value);
    expect(activeData?.elementCount).toBe(sample.elementCount);

    // Invalidate increments epoch and clears loading flag.
    const invalidatedEpoch = store.invalidateTab('tab-1');
    expect(invalidatedEpoch).toBeGreaterThan(epoch);
    expect(store.activeEntry.value.isLoading).toBe(false);

    // Locale updates reactively.
    store.setLocale('ja');
    expect(store.locale.value).toBe('ja');

    // Removing tab-2 cleans up its entry.
    store.removeTab('tab-2');
    expect(store.getEntry('tab-2').statsState.kind).toBe('empty');
  });
});
