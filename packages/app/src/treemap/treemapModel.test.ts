import { buildOutline } from '@xmlens/core';
import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import enCatalog from '../../../../locales/en.json';
import jaCatalog from '../../../../locales/ja.json';
import { TreemapSvgCanvas } from './TreemapPanel';
import {
  applyTreemapResultToEntry,
  createInitialTabTreemapEntry,
  getTreemapLayout,
  handleTreemapKeyDown,
  shouldDiscardAsyncTreemapResult,
  syncTreemapSelectionFromOffset,
  treemapStateFromValidationStatus,
  treemapStateFromWorkerOutcome,
} from './treemapModel';
import { createTreemapStore } from './treemapStore';

type GenericVNode = VNode<Record<string, unknown>>;

function isVNodeLike(value: unknown): value is GenericVNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    'props' in value &&
    typeof (value as { props: unknown }).props === 'object' &&
    (value as { props: unknown }).props !== null
  );
}

function collectVNodes(node: unknown, out: GenericVNode[] = []): GenericVNode[] {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVNodes(item, out);
    }
    return out;
  }
  if (!isVNodeLike(node)) {
    return out;
  }
  out.push(node);
  const children = node.props.children;
  if (children !== undefined && children !== null) {
    collectVNodes(children, out);
  }
  return out;
}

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

  it('emits lowercase tabindex (never camelCase tabIndex) on SVG tiles and aligns sample DOM order with roving keyboard focus', () => {
    for (const sampleXml of [enCatalog['preview.sampleXml'], jaCatalog['preview.sampleXml']]) {
      const outline = buildOutline(sampleXml);
      expect(outline.status).toBe('ok');
      if (outline.status !== 'ok') return;

      const state = treemapStateFromWorkerOutcome({ status: 'ok', result: outline });
      expect(state?.kind).toBe('ok');
      if (!state) return;

      const layout = getTreemapLayout(state);
      expect(layout).not.toBeNull();
      if (!layout || layout.terminalRects.length < 3) return;

      const initialEntry = applyTreemapResultToEntry(createInitialTabTreemapEntry(), state);
      const firstTerminal = layout.terminalRects[0];
      const secondTerminal = layout.terminalRects[1];
      expect(firstTerminal).toBeDefined();
      expect(secondTerminal).toBeDefined();
      if (!firstTerminal || !secondTerminal) return;

      // In `preview.sampleXml`, nodeId=8 (<num>, depth 5) is expanded as terminalRects[0],
      // so tiles.first() in DOM order matches focusedNodeId and receives tabindex=0.
      expect(firstTerminal.nodeId).toBe(8);
      expect(firstTerminal.qname).toBe('num');
      expect(firstTerminal.depth).toBe(5);
      expect(firstTerminal.startOffset).toBeGreaterThan(0);
      expect(initialEntry.focusedNodeId).toBe(firstTerminal.nodeId);

      const initialVNode = TreemapSvgCanvas({
        layout,
        canvasLabel: 'Element span treemap',
        focusTargetId: initialEntry.focusedNodeId,
        selectedNodeId: initialEntry.selectedNodeId,
        ancestorMatchedIds: new Set<number>(),
        formatTileLabel: (tile) => `${tile.qname}, depth ${tile.depth}`,
      });

      const allInitialNodes = collectVNodes(initialVNode);
      for (const vnode of allInitialNodes) {
        expect('tabIndex' in vnode.props).toBe(false);
        expect('style' in vnode.props).toBe(false);
      }

      const initialTiles = allInitialNodes.filter((vnode) => vnode.type === 'g');
      expect(initialTiles).toHaveLength(layout.terminalRects.length);
      for (let i = 0; i < initialTiles.length; i += 1) {
        const g = initialTiles[i];
        const expectedTile = layout.terminalRects[i];
        expect(g).toBeDefined();
        expect(expectedTile).toBeDefined();
        if (!g || !expectedTile) continue;

        expect('tabindex' in g.props).toBe(true);
        expect('tabIndex' in g.props).toBe(false);
        expect(g.props['data-node-id']).toBe(String(expectedTile.nodeId));
        expect(g.props['data-start-offset']).toBe(String(expectedTile.startOffset));
        expect(g.props.tabindex).toBe(i === 0 ? 0 : -1);
      }

      // ArrowRight from first tile advances roving tabindex to terminalRects[1] (tiles.nth(1)).
      const stepRight = handleTreemapKeyDown(initialEntry, 'ArrowRight');
      expect(stepRight.handled).toBe(true);
      expect(stepRight.nextEntry.focusedNodeId).toBe(secondTerminal.nodeId);
      expect(secondTerminal.startOffset).toBeGreaterThan(0);
      expect(secondTerminal.startOffset).not.toBe(firstTerminal.startOffset);

      const afterRightVNode = TreemapSvgCanvas({
        layout,
        canvasLabel: 'Element span treemap',
        focusTargetId: stepRight.nextEntry.focusedNodeId,
        selectedNodeId: stepRight.nextEntry.selectedNodeId,
        ancestorMatchedIds: new Set<number>(),
        formatTileLabel: (tile) => `${tile.qname}, depth ${tile.depth}`,
      });

      const afterRightTiles = collectVNodes(afterRightVNode).filter((vnode) => vnode.type === 'g');
      expect(afterRightTiles[0]?.props.tabindex).toBe(-1);
      expect(afterRightTiles[1]?.props.tabindex).toBe(0);
    }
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
