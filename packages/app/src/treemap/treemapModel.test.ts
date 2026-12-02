import { buildOutline } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import {
  applyTreemapResultToEntry,
  createInitialTabTreemapEntry,
  handleTreemapKeyDown,
  shouldDiscardAsyncTreemapResult,
  syncTreemapSelectionFromOffset,
  treemapStateFromValidationStatus,
  treemapStateFromWorkerOutcome,
} from './treemapModel';
import { createTreemapStore } from './treemapStore';

describe('treemapModel', () => {
  it('maps validation and worker statuses cleanly', () => {
    expect(treemapStateFromValidationStatus({ kind: 'empty' })).toEqual({ kind: 'empty' });
    expect(treemapStateFromValidationStatus({ kind: 'too-large', limitMb: 1 })).toEqual({
      kind: 'too-large',
      limitMb: 1,
    });
    expect(treemapStateFromValidationStatus({ kind: 'worker-timeout' })).toEqual({
      kind: 'timeout',
    });
    expect(
      treemapStateFromValidationStatus({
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
      treemapStateFromValidationStatus({
        kind: 'checked',
        result: {
          wellFormed: true,
          diagnostics: [],
          elementCount: 1,
          truncatedDiagnostics: false,
          rootElement: 'root',
        },
      }),
    ).toBeNull();

    expect(treemapStateFromWorkerOutcome({ status: 'cancelled' })).toBeNull();
    expect(treemapStateFromWorkerOutcome({ status: 'timeout' })).toEqual({ kind: 'timeout' });
    expect(treemapStateFromWorkerOutcome({ status: 'error', message: 'boom' })).toEqual({
      kind: 'error',
      detail: 'boom',
    });
  });

  it('discards stale or composing async treemap results', () => {
    expect(
      shouldDiscardAsyncTreemapResult({
        requestEpoch: 1,
        currentEpoch: 1,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: false,
      }),
    ).toBe(false);

    expect(
      shouldDiscardAsyncTreemapResult({
        requestEpoch: 1,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: false,
      }),
    ).toBe(true);

    expect(
      shouldDiscardAsyncTreemapResult({
        requestEpoch: 1,
        currentEpoch: 1,
        sentText: '<a/>',
        currentText: '<b/>',
        isComposing: false,
      }),
    ).toBe(true);

    expect(
      shouldDiscardAsyncTreemapResult({
        requestEpoch: 1,
        currentEpoch: 1,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: true,
      }),
    ).toBe(true);
  });

  it('syncs selection from caret offset without stealing focus while treemap has focus', () => {
    const xml = '<root><first>alpha</first><second><leaf>beta</leaf></second></root>';
    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const state = treemapStateFromWorkerOutcome({ status: 'ok', result: outline });
    expect(state?.kind).toBe('ok');
    if (!state) return;

    const entry = applyTreemapResultToEntry(createInitialTabTreemapEntry(), state);
    const leafOffset = xml.indexOf('beta');

    // When treemapHasFocus is true, selection/focus must not be altered.
    const untouched = syncTreemapSelectionFromOffset(entry, leafOffset, {
      treemapHasFocus: true,
    });
    expect(untouched).toBe(entry);

    // When treemapHasFocus is false, highlights <leaf>
    const synced = syncTreemapSelectionFromOffset(entry, leafOffset, {
      treemapHasFocus: false,
    });
    const leafNode = outline.nodes.find((n) => n.qname === 'leaf');
    expect(synced.selectedNodeId).toBe(leafNode?.id);
    expect(synced.focusedNodeId).toBe(leafNode?.id);

    // Caret on ancestor <second> highlights container <second>
    const secondOffset = xml.indexOf('<leaf>');
    const syncedAncestor = syncTreemapSelectionFromOffset(synced, secondOffset, {
      treemapHasFocus: false,
    });
    const secondNode = outline.nodes.find((n) => n.qname === 'second');
    expect(syncedAncestor.selectedNodeId).toBe(secondNode?.id);
  });

  it('navigates terminal tiles via keyboard and activates caret jump on Enter/Space', () => {
    const xml = '<root><a>11111</a><b>22222</b><c>33333</c></root>';
    const outline = buildOutline(xml);
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    const state = treemapStateFromWorkerOutcome({ status: 'ok', result: outline }, { minArea: 0 });
    expect(state?.kind).toBe('ok');
    if (!state) return;

    let entry = applyTreemapResultToEntry(createInitialTabTreemapEntry(), state);
    const stepRight = handleTreemapKeyDown(entry, 'ArrowRight');
    expect(stepRight.handled).toBe(true);
    entry = stepRight.nextEntry;

    const stepEnd = handleTreemapKeyDown(entry, 'End');
    expect(stepEnd.handled).toBe(true);
    entry = stepEnd.nextEntry;

    const stepEnter = handleTreemapKeyDown(entry, 'Enter');
    expect(stepEnter.handled).toBe(true);
    expect(stepEnter.activateNodeOffset).not.toBeNull();
    expect(stepEnter.nextEntry.lastActivatedJump?.offset).toBe(stepEnter.activateNodeOffset);
  });
});

describe('createTreemapStore', () => {
  it('isolates treemap entries across document tabs', () => {
    const store = createTreemapStore({ initialTabId: 'tab-1', initialLocale: 'en' });
    const outline = buildOutline('<doc><section>hello</section></doc>');
    expect(outline.status).toBe('ok');
    if (outline.status !== 'ok') return;

    store.beginRequest('tab-1');
    expect(store.activeEntry.value.isLoading).toBe(true);

    store.applyWorkerOutcome('tab-1', { status: 'ok', result: outline });
    expect(store.activeTreemapState.value.kind).toBe('ok');

    store.setActiveDocTab('tab-2');
    expect(store.activeTreemapState.value.kind).toBe('empty');

    store.setActiveDocTab('tab-1');
    expect(store.activeTreemapState.value.kind).toBe('ok');
  });
});
