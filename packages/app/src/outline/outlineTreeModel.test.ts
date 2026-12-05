import { buildOutline } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import { createOutlineStore } from './outlineStore';
import {
  activateOutlineNode,
  applyOutlineResultToEntry,
  buildOutlineTreeMeta,
  computeOutlineSourceSignature,
  computeOutlineVirtualWindow,
  computeScrollTopForOutlineRow,
  createInitialTabOutlineEntry,
  flattenVisibleOutlineRows,
  handleOutlineTreeKeyDown,
  OUTLINE_ROW_HEIGHT_PX,
  OUTLINE_VIRTUAL_OVERSCAN,
  OUTLINE_VIRTUALIZATION_THRESHOLD,
  outlineSourceSignaturesMatch,
  outlineStateFromValidationStatus,
  outlineStateFromWorkerOutcome,
  shouldDiscardAsyncOutlineResult,
  syncEntrySelectionFromOffset,
  toggleOutlineNodeExpanded,
} from './outlineTreeModel';

const SAMPLE_XML = [
  '<root xmlns="urn:example">',
  '  <meta><title>Doc</title></meta>',
  '  <body>',
  '    <section id="s1"><p>One</p><p>Two</p></section>',
  '    <section id="s2"><p>Three</p></section>',
  '  </body>',
  '</root>',
].join('\n');

function buildSampleNodes() {
  const res = buildOutline(SAMPLE_XML);
  if (res.status !== 'ok') {
    throw new Error('Expected sample XML to be well-formed');
  }
  return res;
}

describe('outlineTreeModel', () => {
  it('maps worker and validation outcomes across all 7 outline status kinds', () => {
    expect(outlineStateFromWorkerOutcome({ status: 'cancelled' })).toBeNull();
    expect(outlineStateFromWorkerOutcome({ status: 'timeout' })).toEqual({ kind: 'timeout' });
    expect(outlineStateFromWorkerOutcome({ status: 'error', message: 'boom' })).toEqual({
      kind: 'error',
      detail: 'boom',
    });
    expect(outlineStateFromWorkerOutcome({ status: 'ok', result: { status: 'empty' } })).toEqual({
      kind: 'empty',
    });
    expect(
      outlineStateFromWorkerOutcome({
        status: 'ok',
        result: { status: 'not-well-formed', diagnostics: [] },
      }),
    ).toEqual({ kind: 'not-well-formed' });

    const sample = buildSampleNodes();
    expect(outlineStateFromWorkerOutcome({ status: 'ok', result: sample })).toEqual({
      kind: 'ok',
      nodes: sample.nodes,
      maxDepth: sample.maxDepth,
      truncated: false,
    });

    const truncatedRes = buildOutline(SAMPLE_XML, { maxNodes: 3 });
    expect(truncatedRes.status).toBe('ok');
    if (truncatedRes.status === 'ok') {
      expect(truncatedRes.truncated).toBe(true);
      expect(outlineStateFromWorkerOutcome({ status: 'ok', result: truncatedRes })).toEqual({
        kind: 'truncated',
        nodes: truncatedRes.nodes,
        maxDepth: truncatedRes.maxDepth,
        truncated: true,
      });
    }

    expect(outlineStateFromValidationStatus({ kind: 'empty' })).toEqual({ kind: 'empty' });
    expect(outlineStateFromValidationStatus({ kind: 'too-large', limitMb: 1 })).toEqual({
      kind: 'too-large',
      limitMb: 1,
    });
    expect(outlineStateFromValidationStatus({ kind: 'worker-timeout' })).toEqual({
      kind: 'timeout',
    });
    expect(outlineStateFromValidationStatus({ kind: 'worker-error', detail: 'crash' })).toEqual({
      kind: 'error',
      detail: 'crash',
    });
    expect(
      outlineStateFromValidationStatus({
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
      outlineStateFromValidationStatus({
        kind: 'checked',
        result: { wellFormed: true, diagnostics: [], elementCount: 1, truncatedDiagnostics: false },
      }),
    ).toBeNull();
  });

  it('discards stale epoch, modified text, or composing outline results', () => {
    expect(
      shouldDiscardAsyncOutlineResult({
        requestEpoch: 1,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: false,
      }),
    ).toBe(true);
    expect(
      shouldDiscardAsyncOutlineResult({
        requestEpoch: 2,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<b/>',
        isComposing: false,
      }),
    ).toBe(true);
    expect(
      shouldDiscardAsyncOutlineResult({
        requestEpoch: 2,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: true,
      }),
    ).toBe(true);
    expect(
      shouldDiscardAsyncOutlineResult({
        requestEpoch: 2,
        currentEpoch: 2,
        sentText: '<a/>',
        currentText: '<a/>',
        isComposing: false,
      }),
    ).toBe(false);
  });

  it('precomputes sibling metadata and iteratively flattens visible rows (including 5,000+ levels)', () => {
    const sample = buildSampleNodes();
    const meta = buildOutlineTreeMeta(sample.nodes);
    expect(meta[0]).toEqual({ childIds: [1, 3], setSize: 1, posInSet: 1 });
    expect(meta[1]).toEqual({ childIds: [2], setSize: 2, posInSet: 1 });
    expect(meta[3]).toEqual({ childIds: [4, 7], setSize: 2, posInSet: 2 });

    const entry = applyOutlineResultToEntry(createInitialTabOutlineEntry(), {
      kind: 'ok',
      nodes: sample.nodes,
      maxDepth: sample.maxDepth,
      truncated: false,
    });
    // Only root (`id: 0`) is expanded initially -> root, meta, body are visible.
    const initialRows = flattenVisibleOutlineRows(sample.nodes, entry.expandedIds, meta);
    expect(initialRows.map((r) => r.node.qname)).toEqual(['root', 'meta', 'body']);
    expect(initialRows.map((r) => [r.level, r.setSize, r.posInSet])).toEqual([
      [1, 1, 1],
      [2, 2, 1],
      [2, 2, 2],
    ]);

    // Deep nesting 5,000 levels must flatten iteratively without stack overflow.
    const depth = 5000;
    const deepXml = `${'<n>'.repeat(depth)}${'</n>'.repeat(depth)}`;
    const deepRes = buildOutline(deepXml);
    expect(deepRes.status).toBe('ok');
    if (deepRes.status === 'ok') {
      const allExpanded = new Set(deepRes.nodes.map((n) => n.id));
      const deepRows = flattenVisibleOutlineRows(deepRes.nodes, allExpanded);
      expect(deepRows).toHaveLength(depth);
      expect(deepRows[depth - 1]?.level).toBe(depth);
    }
  });

  it('handles ARIA tree keyboard navigation (ArrowDown/Up/Right/Left, Home/End, Enter)', () => {
    const sample = buildSampleNodes();
    const meta = buildOutlineTreeMeta(sample.nodes);
    let entry = applyOutlineResultToEntry(createInitialTabOutlineEntry(), {
      kind: 'ok',
      nodes: sample.nodes,
      maxDepth: sample.maxDepth,
      truncated: false,
    });
    expect(entry.focusedNodeId).toBe(0);

    // ArrowDown -> meta (id 1)
    let res = handleOutlineTreeKeyDown(entry, 'ArrowDown', meta);
    expect(res.handled).toBe(true);
    expect(res.activateNodeOffset).toBeNull();
    entry = res.nextEntry;
    expect(entry.focusedNodeId).toBe(1);

    // ArrowRight on collapsed meta -> expands meta, stays on meta
    res = handleOutlineTreeKeyDown(entry, 'ArrowRight', meta);
    entry = res.nextEntry;
    expect(entry.expandedIds.has(1)).toBe(true);
    expect(entry.focusedNodeId).toBe(1);

    // ArrowRight on expanded meta -> moves to child <title> (id 2)
    res = handleOutlineTreeKeyDown(entry, 'ArrowRight', meta);
    entry = res.nextEntry;
    expect(entry.focusedNodeId).toBe(2);

    // Enter on <title> -> returns its startOffset without altering expansion
    res = handleOutlineTreeKeyDown(entry, 'Enter', meta);
    entry = res.nextEntry;
    expect(res.activateNodeOffset).toBe(sample.nodes[2]?.startOffset);
    expect(entry.selectedNodeId).toBe(2);

    // ArrowLeft on leaf <title> -> moves to parent <meta> (id 1)
    res = handleOutlineTreeKeyDown(entry, 'ArrowLeft', meta);
    entry = res.nextEntry;
    expect(entry.focusedNodeId).toBe(1);

    // ArrowLeft on expanded <meta> -> collapses <meta>
    res = handleOutlineTreeKeyDown(entry, 'ArrowLeft', meta);
    entry = res.nextEntry;
    expect(entry.expandedIds.has(1)).toBe(false);
    expect(entry.focusedNodeId).toBe(1);

    // End -> last visible row (<body>, id 3)
    res = handleOutlineTreeKeyDown(entry, 'End', meta);
    entry = res.nextEntry;
    expect(entry.focusedNodeId).toBe(3);

    // Home -> root (<root>, id 0)
    res = handleOutlineTreeKeyDown(entry, 'Home', meta);
    entry = res.nextEntry;
    expect(entry.focusedNodeId).toBe(0);
  });

  it('syncs selection and expands ancestors from caret offset unless tree has focus or jump just landed on startOffset', () => {
    const sample = buildSampleNodes();
    let entry = applyOutlineResultToEntry(createInitialTabOutlineEntry(), {
      kind: 'ok',
      nodes: sample.nodes,
      maxDepth: sample.maxDepth,
      truncated: false,
    });

    // Offset inside `<p>Two</p>` (id 6) -> expands body (3) and section#s1 (4), selects 6.
    const pTwoOffset = SAMPLE_XML.indexOf('Two');
    entry = syncEntrySelectionFromOffset(entry, pTwoOffset, { treeHasFocus: false });
    expect(entry.selectedNodeId).toBe(6);
    expect(entry.focusedNodeId).toBe(6);
    expect(entry.expandedIds.has(3)).toBe(true);
    expect(entry.expandedIds.has(4)).toBe(true);

    // While focus is inside the tree, caret updates do NOT steal selection/focus/expansion.
    const metaTitleOffset = SAMPLE_XML.indexOf('Doc');
    const unchanged = syncEntrySelectionFromOffset(entry, metaTitleOffset, {
      treeHasFocus: true,
    });
    expect(unchanged).toBe(entry);

    // Activating section#s2 (id 7) via Enter/click sets lastActivatedJump at its startOffset;
    // subsequent caret sync at that exact startOffset preserves section#s2 instead of falling back to <body>.
    const activated = activateOutlineNode(entry, 7);
    expect(activated.offset).toBe(sample.nodes[7]?.startOffset);
    const jumpOffset = activated.offset ?? -1;
    expect(jumpOffset).toBeGreaterThanOrEqual(0);
    const syncedAtStart = syncEntrySelectionFromOffset(activated.nextEntry, jumpOffset, {
      treeHasFocus: false,
    });
    expect(syncedAtStart.selectedNodeId).toBe(7);

    // Moving caret away from that startOffset clears the jump guard and syncs normally.
    const syncedInsideTitle = syncEntrySelectionFromOffset(syncedAtStart, metaTitleOffset, {
      treeHasFocus: false,
    });
    expect(syncedInsideTitle.selectedNodeId).toBe(2);
    expect(syncedInsideTitle.expandedIds.has(1)).toBe(true);
  });

  it('toggles node expansion via mouse toggle action', () => {
    const sample = buildSampleNodes();
    let entry = applyOutlineResultToEntry(createInitialTabOutlineEntry(), {
      kind: 'ok',
      nodes: sample.nodes,
      maxDepth: sample.maxDepth,
      truncated: false,
    });
    entry = toggleOutlineNodeExpanded(entry, 3);
    expect(entry.expandedIds.has(3)).toBe(true);
    entry = toggleOutlineNodeExpanded(entry, 3);
    expect(entry.expandedIds.has(3)).toBe(false);
  });
});

describe('outlineStore (signals)', () => {
  it('maintains per-tab outline signals independently and computes visible rows', () => {
    const store = createOutlineStore({ initialTabId: 'tab-1', initialLocale: 'en' });
    const sample = buildSampleNodes();

    const epoch = store.beginRequest('tab-1');
    expect(epoch).toBe(1);
    expect(store.activeEntry.value.isLoading).toBe(true);

    store.applyWorkerOutcome('tab-1', { status: 'ok', result: sample });
    expect(store.activeOutlineState.value.kind).toBe('ok');
    expect(store.activeVisibleRows.value.map((r) => r.node.qname)).toEqual([
      'root',
      'meta',
      'body',
    ]);

    // Switch to tab-2 and mark not-well-formed without disturbing tab-1 outline.
    store.setActiveDocTab('tab-2');
    store.applyValidationStatus('tab-2', {
      kind: 'checked',
      result: { wellFormed: false, diagnostics: [], elementCount: 0, truncatedDiagnostics: false },
    });
    expect(store.activeOutlineState.value.kind).toBe('not-well-formed');
    expect(store.activeVisibleRows.value).toEqual([]);

    // Switch back to tab-1 -> outline is still intact.
    store.setActiveDocTab('tab-1');
    expect(store.activeOutlineState.value.kind).toBe('ok');
    expect(store.activeVisibleRows.value).toHaveLength(3);

    // Caret sync updates selectedNodeId unless treeHasFocus is true.
    store.syncFromCaretOffset('tab-1', SAMPLE_XML.indexOf('Three'));
    expect(store.activeEntry.value.selectedNodeId).toBe(8);
    store.setTreeHasFocus(true);
    store.syncFromCaretOffset('tab-1', SAMPLE_XML.indexOf('Doc'));
    expect(store.activeEntry.value.selectedNodeId).toBe(8);
    store.setTreeHasFocus(false);

    // Removing tab-2 cleans up its entry.
    store.removeTab('tab-2');
    expect(store.getEntry('tab-2').outlineState.kind).toBe('empty');
  });

  it('tracks lightweight sourceSignature across ok/truncated outcomes and resets on non-node states', () => {
    const store = createOutlineStore({ initialTabId: 'tab-1', initialLocale: 'en' });
    const sample = buildSampleNodes();
    const sig = computeOutlineSourceSignature(SAMPLE_XML);

    expect(outlineSourceSignaturesMatch(sig, computeOutlineSourceSignature(SAMPLE_XML))).toBe(true);
    expect(
      outlineSourceSignaturesMatch(
        sig,
        computeOutlineSourceSignature(SAMPLE_XML.replace('Doc', 'Dco')),
      ),
    ).toBe(false);
    expect(outlineSourceSignaturesMatch(sig, null)).toBe(false);

    store.applyWorkerOutcome('tab-1', { status: 'ok', result: sample }, { sourceSignature: sig });
    expect(outlineSourceSignaturesMatch(store.getEntry('tab-1').sourceSignature, sig)).toBe(true);

    // invalidateTab bumps epoch for in-flight cancellation without wiping completed sourceSignature.
    store.invalidateTab('tab-1');
    expect(outlineSourceSignaturesMatch(store.getEntry('tab-1').sourceSignature, sig)).toBe(true);

    store.applyValidationStatus('tab-1', {
      kind: 'checked',
      result: { wellFormed: false, diagnostics: [], elementCount: 0, truncatedDiagnostics: false },
    });
    expect(store.getEntry('tab-1').sourceSignature).toBeNull();
  });
});

describe('outlineTreeModel virtualization helpers', () => {
  it('computes non-virtualized window when totalCount <= threshold (including empty and 500)', () => {
    expect(
      computeOutlineVirtualWindow({
        totalCount: 0,
        scrollTop: 120,
        viewportHeight: 300,
        rowHeight: OUTLINE_ROW_HEIGHT_PX,
        overscan: OUTLINE_VIRTUAL_OVERSCAN,
        pinnedIndex: 0,
      }),
    ).toEqual({
      isVirtualized: false,
      totalCount: 0,
      startIndex: 0,
      endIndex: -1,
      pinnedBeforeIndex: null,
      pinnedAfterIndex: null,
      topSpacerHeightPx: 0,
      bottomSpacerHeightPx: 0,
      totalHeightPx: 0,
    });

    const atThreshold = computeOutlineVirtualWindow({
      totalCount: OUTLINE_VIRTUALIZATION_THRESHOLD,
      scrollTop: 500,
      viewportHeight: 280,
      rowHeight: OUTLINE_ROW_HEIGHT_PX,
      overscan: OUTLINE_VIRTUAL_OVERSCAN,
      pinnedIndex: 10,
    });
    expect(atThreshold).toEqual({
      isVirtualized: false,
      totalCount: OUTLINE_VIRTUALIZATION_THRESHOLD,
      startIndex: 0,
      endIndex: OUTLINE_VIRTUALIZATION_THRESHOLD - 1,
      pinnedBeforeIndex: null,
      pinnedAfterIndex: null,
      topSpacerHeightPx: 0,
      bottomSpacerHeightPx: 0,
      totalHeightPx: OUTLINE_VIRTUALIZATION_THRESHOLD * OUTLINE_ROW_HEIGHT_PX,
    });

    const aboveThreshold = computeOutlineVirtualWindow({
      totalCount: OUTLINE_VIRTUALIZATION_THRESHOLD + 1,
      scrollTop: 0,
      viewportHeight: 280,
      rowHeight: OUTLINE_ROW_HEIGHT_PX,
      overscan: OUTLINE_VIRTUAL_OVERSCAN,
      pinnedIndex: null,
    });
    expect(aboveThreshold.isVirtualized).toBe(true);
    expect(aboveThreshold.startIndex).toBe(0);
    expect(aboveThreshold.endIndex).toBe(17);
  });

  it('computes head, middle, clamped tail, zero-viewport, custom overscan, and pinned row placement', () => {
    const rowH = OUTLINE_ROW_HEIGHT_PX;
    const totalCount = 2500;

    // Head + pinned row far below
    const headWin = computeOutlineVirtualWindow({
      totalCount,
      scrollTop: 0,
      viewportHeight: rowH * 10,
      rowHeight: rowH,
      overscan: 8,
      pinnedIndex: 2499,
    });
    expect(headWin).toEqual({
      isVirtualized: true,
      totalCount,
      startIndex: 0,
      endIndex: 17,
      pinnedBeforeIndex: null,
      pinnedAfterIndex: 2499,
      topSpacerHeightPx: 0,
      bottomSpacerHeightPx: (totalCount - 18) * rowH,
      totalHeightPx: totalCount * rowH,
    });

    // Middle + height conservation + pinned row inside vs before vs after
    const midWin = computeOutlineVirtualWindow({
      totalCount,
      scrollTop: rowH * 100,
      viewportHeight: rowH * 10,
      rowHeight: rowH,
      overscan: 8,
      pinnedIndex: 5,
    });
    expect(midWin.startIndex).toBe(92);
    expect(midWin.endIndex).toBe(117);
    expect(midWin.pinnedBeforeIndex).toBe(5);
    expect(midWin.pinnedAfterIndex).toBeNull();
    expect(
      midWin.topSpacerHeightPx +
        (midWin.endIndex - midWin.startIndex + 1) * rowH +
        midWin.bottomSpacerHeightPx,
    ).toBe(midWin.totalHeightPx);

    const midInsidePinned = computeOutlineVirtualWindow({
      totalCount,
      scrollTop: rowH * 100,
      viewportHeight: rowH * 10,
      rowHeight: rowH,
      overscan: 8,
      pinnedIndex: 105,
    });
    expect(midInsidePinned.pinnedBeforeIndex).toBeNull();
    expect(midInsidePinned.pinnedAfterIndex).toBeNull();

    // Overflow scrollTop clamps to tail without negative bottom spacer
    const tailOverflow = computeOutlineVirtualWindow({
      totalCount,
      scrollTop: 999_999,
      viewportHeight: rowH * 10,
      rowHeight: rowH,
      overscan: 0,
      pinnedIndex: 9999,
    });
    expect(tailOverflow.startIndex).toBe(2490);
    expect(tailOverflow.endIndex).toBe(2499);
    expect(tailOverflow.bottomSpacerHeightPx).toBe(0);
    expect(tailOverflow.pinnedBeforeIndex).toBeNull();
    expect(tailOverflow.pinnedAfterIndex).toBeNull();

    // Zero viewport height falls back safely to a single visible anchor row + custom overscan
    const zeroViewport = computeOutlineVirtualWindow({
      totalCount,
      scrollTop: rowH * 50,
      viewportHeight: 0,
      rowHeight: rowH,
      overscan: 20,
      pinnedIndex: -1,
    });
    expect(zeroViewport.startIndex).toBe(30);
    expect(zeroViewport.endIndex).toBe(70);
    expect(zeroViewport.pinnedBeforeIndex).toBeNull();
    expect(zeroViewport.pinnedAfterIndex).toBeNull();
  });

  it('computes nearest scrollTop adjustment for offscreen rows and ignores visible/invalid targets', () => {
    const rowH = OUTLINE_ROW_HEIGHT_PX;
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: -1,
        totalCount: 2500,
        currentScrollTop: 0,
        viewportHeight: rowH * 10,
        rowHeight: rowH,
        stageOffsetTop: 0,
      }),
    ).toBeNull();
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: 2500,
        totalCount: 2500,
        currentScrollTop: 0,
        viewportHeight: rowH * 10,
        rowHeight: rowH,
        stageOffsetTop: 0,
      }),
    ).toBeNull();
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: 10,
        totalCount: 2500,
        currentScrollTop: 0,
        viewportHeight: 0,
        rowHeight: rowH,
        stageOffsetTop: 0,
      }),
    ).toBeNull();

    // Already completely visible inside [100 * rowH, 110 * rowH]
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: 105,
        totalCount: 2500,
        currentScrollTop: rowH * 100,
        viewportHeight: rowH * 10,
        rowHeight: rowH,
        stageOffsetTop: 0,
      }),
    ).toBeNull();

    // Above viewport scrolls up to rowTop (including row 0 revealing truncated banner stageOffsetTop)
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: 50,
        totalCount: 2500,
        currentScrollTop: rowH * 100,
        viewportHeight: rowH * 10,
        rowHeight: rowH,
        stageOffsetTop: 26,
      }),
    ).toBe(26 + 50 * rowH);
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: 0,
        totalCount: 2500,
        currentScrollTop: rowH * 100,
        viewportHeight: rowH * 10,
        rowHeight: rowH,
        stageOffsetTop: 26,
      }),
    ).toBe(0);

    // Below viewport scrolls down just enough to reveal row bottom
    expect(
      computeScrollTopForOutlineRow({
        rowIndex: 2499,
        totalCount: 2500,
        currentScrollTop: 0,
        viewportHeight: rowH * 10,
        rowHeight: rowH,
        stageOffsetTop: 26,
      }),
    ).toBe(26 + 2500 * rowH - rowH * 10);
  });
});
