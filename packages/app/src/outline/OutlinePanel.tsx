import { formatMessage, type LocaleCode, type MessageCatalog } from '@xmlens/core';
import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ValidationMessageKey } from '../validationView';
import type { OutlineStore } from './outlineStore';
import {
  computeOutlineVirtualWindow,
  computeScrollTopForOutlineRow,
  getOutlineNodesList,
  OUTLINE_ROW_HEIGHT_PX,
  OUTLINE_VIRTUAL_OVERSCAN,
  type TabOutlineState,
  type VisibleOutlineRow,
} from './outlineTreeModel';

export interface OutlinePanelProps {
  readonly store: OutlineStore;
  readonly catalogs: Readonly<Record<LocaleCode, MessageCatalog>>;
  readonly onSelectOffset: (offset: number) => void;
}

interface ViewportMetrics {
  readonly scrollTop: number;
  readonly viewportHeight: number;
  readonly stageOffsetTop: number;
}

interface NavSyncSnapshot {
  readonly activeDocTabId: string;
  readonly activeSideTab: string;
  readonly focusedNodeId: number | null;
  readonly selectedNodeId: number | null;
  readonly visibleCount: number;
  readonly viewportHeight: number;
}

const MAX_OUTLINE_INDENT_DEPTH = 12;

function getOutlineDepthClass(level: number): string {
  const safeLevel = Math.max(1, level);
  if (safeLevel > MAX_OUTLINE_INDENT_DEPTH) {
    return 'outline-depth-deep';
  }
  return `outline-depth-${safeLevel}`;
}

function getStatusMessage(
  state: TabOutlineState,
  t: (key: ValidationMessageKey, params?: Readonly<Record<string, string | number>>) => string,
): { readonly text: string; readonly isError: boolean } | null {
  switch (state.kind) {
    case 'empty':
      return { text: t('outline.empty'), isError: false };
    case 'not-well-formed':
      return { text: t('outline.notWellFormed'), isError: true };
    case 'too-large':
      return { text: t('outline.tooLarge', { limitMb: state.limitMb }), isError: true };
    case 'timeout':
      return { text: t('outline.timeout'), isError: true };
    case 'error':
      return {
        text: state.detail
          ? t('outline.error', { detail: state.detail })
          : t('outline.errorGeneric'),
        isError: true,
      };
    case 'ok':
    case 'truncated':
      return null;
  }
}

function measureViewportMetrics(
  scrollEl: HTMLElement | null,
  stageEl: HTMLElement | null,
): ViewportMetrics {
  if (!scrollEl) {
    return { scrollTop: 0, viewportHeight: 0, stageOffsetTop: 0 };
  }
  const scrollTop = scrollEl.scrollTop;
  const viewportHeight = scrollEl.clientHeight;
  const stageOffsetTop = stageEl
    ? Math.max(
        0,
        stageEl.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollTop,
      )
    : 0;
  return { scrollTop, viewportHeight, stageOffsetTop };
}

function metricsDiffer(a: ViewportMetrics, b: ViewportMetrics): boolean {
  return (
    Math.abs(a.scrollTop - b.scrollTop) >= 0.5 ||
    Math.abs(a.viewportHeight - b.viewportHeight) >= 0.5 ||
    Math.abs(a.stageOffsetTop - b.stageOffsetTop) >= 0.5
  );
}

export function OutlinePanel({ store, catalogs, onSelectOffset }: OutlinePanelProps): JSX.Element {
  const locale = store.locale.value;
  const activeSideTab = store.activeSideTab.value;
  const activeDocTabId = store.activeDocTabId.value;
  const treeHasFocus = store.treeHasFocus.value;
  const entry = store.activeEntry.value;
  const visibleRows = store.activeVisibleRows.value;
  const state = entry.outlineState;
  const nodes = getOutlineNodesList(state);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const topSpacerRef = useRef<HTMLDivElement | null>(null);
  const bottomSpacerRef = useRef<HTMLDivElement | null>(null);
  const treeRef = useRef<HTMLUListElement | null>(null);
  const pinnedItemRef = useRef<HTMLLIElement | null>(null);
  const prevPinnedElRef = useRef<HTMLLIElement | null>(null);
  const isCommittingRenderRef = useRef<boolean>(false);
  const wasFocusedBeforeCommitRef = useRef<boolean>(false);
  const prevNavRef = useRef<NavSyncSnapshot | null>(null);

  const [metrics, setMetrics] = useState<ViewportMetrics>({
    scrollTop: 0,
    viewportHeight: 0,
    stageOffsetTop: 0,
  });

  const t = (
    key: ValidationMessageKey,
    params?: Readonly<Record<string, string | number>>,
  ): string => formatMessage(catalogs[locale], catalogs.en, key, params);

  const candidateFocusId =
    entry.focusedNodeId ?? entry.selectedNodeId ?? visibleRows[0]?.node.id ?? null;
  const candidateFocusIndex =
    candidateFocusId !== null
      ? visibleRows.findIndex((row) => row.node.id === candidateFocusId)
      : -1;
  const safeRovingIndex =
    candidateFocusIndex >= 0 ? candidateFocusIndex : visibleRows.length > 0 ? 0 : -1;
  const rovingTargetId =
    safeRovingIndex >= 0 ? (visibleRows[safeRovingIndex]?.node.id ?? null) : null;

  const virtualWindow = computeOutlineVirtualWindow({
    totalCount: visibleRows.length,
    scrollTop: Math.max(0, metrics.scrollTop - metrics.stageOffsetTop),
    viewportHeight: metrics.viewportHeight,
    rowHeight: OUTLINE_ROW_HEIGHT_PX,
    overscan: OUTLINE_VIRTUAL_OVERSCAN,
    pinnedIndex: safeRovingIndex >= 0 ? safeRovingIndex : null,
  });

  const isVirtualized = virtualWindow.isVirtualized;

  // Capture whether focus was inside the tree before Preact patches DOM children so
  // roving focus can be restored synchronously if `insertBefore` moves a node during scroll.
  isCommittingRenderRef.current = true;
  wasFocusedBeforeCommitRef.current = Boolean(
    treeRef.current &&
    document.activeElement instanceof Node &&
    treeRef.current.contains(document.activeElement),
  );

  useEffect(() => {
    const treeEl = treeRef.current;
    if (!treeEl) {
      store.setTreeHasFocus(false);
      return;
    }

    const handleFocusIn = (): void => {
      store.setTreeHasFocus(true);
    };

    const handleFocusOut = (event: FocusEvent): void => {
      if (isCommittingRenderRef.current || !treeEl.isConnected) {
        return;
      }
      const related = event.relatedTarget;
      if (related instanceof Node && treeEl.contains(related)) {
        return;
      }
      store.setTreeHasFocus(false);
    };

    treeEl.addEventListener('focusin', handleFocusIn);
    treeEl.addEventListener('focusout', handleFocusOut);

    return () => {
      treeEl.removeEventListener('focusin', handleFocusIn);
      treeEl.removeEventListener('focusout', handleFocusOut);
      if (!treeRef.current) {
        store.setTreeHasFocus(false);
      }
    };
  }, [store, state.kind, isVirtualized]);

  useEffect(() => {
    if (!isVirtualized || activeSideTab !== 'outline') {
      return;
    }
    const parentEl = containerRef.current?.parentElement ?? null;
    const scrollEl = parentEl instanceof HTMLElement ? parentEl : null;
    if (!scrollEl) {
      return;
    }

    let rafId: number | null = null;
    const syncViewportMetrics = (): void => {
      rafId = null;
      const measured = measureViewportMetrics(scrollEl, stageRef.current);
      setMetrics((prev) => (metricsDiffer(prev, measured) ? measured : prev));
    };

    const handleScroll = (): void => {
      if (rafId !== null) {
        return;
      }
      rafId = requestAnimationFrame(syncViewportMetrics);
    };

    scrollEl.addEventListener('scroll', handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => {
        syncViewportMetrics();
      });
      resizeObserver.observe(scrollEl);
    }
    const handleWindowResize = (): void => {
      syncViewportMetrics();
    };
    window.addEventListener('resize', handleWindowResize);

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      scrollEl.removeEventListener('scroll', handleScroll);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [isVirtualized, activeSideTab, state.kind]);

  useLayoutEffect(() => {
    isCommittingRenderRef.current = false;

    const pinnedIndex = virtualWindow.pinnedBeforeIndex ?? virtualWindow.pinnedAfterIndex;
    const currentPinnedEl = isVirtualized && pinnedIndex !== null ? pinnedItemRef.current : null;
    if (prevPinnedElRef.current && prevPinnedElRef.current !== currentPinnedEl) {
      prevPinnedElRef.current.style.removeProperty('top');
    }

    if (isVirtualized) {
      // Apply virtual spacer heights & pinned row offset purely via CSSOM (style-src 'self' safe).
      if (topSpacerRef.current) {
        topSpacerRef.current.style.height = `${virtualWindow.topSpacerHeightPx}px`;
      }
      if (bottomSpacerRef.current) {
        bottomSpacerRef.current.style.height = `${virtualWindow.bottomSpacerHeightPx}px`;
      }
      if (currentPinnedEl && pinnedIndex !== null) {
        currentPinnedEl.style.top = `${pinnedIndex * OUTLINE_ROW_HEIGHT_PX}px`;
      }
      prevPinnedElRef.current = currentPinnedEl;
    } else {
      prevPinnedElRef.current = null;
    }

    if (activeSideTab !== 'outline' || !treeRef.current) {
      prevNavRef.current = {
        activeDocTabId,
        activeSideTab,
        focusedNodeId: entry.focusedNodeId,
        selectedNodeId: entry.selectedNodeId,
        visibleCount: visibleRows.length,
        viewportHeight: metrics.viewportHeight,
      };
      return;
    }

    const effectiveTreeFocus = treeHasFocus || wasFocusedBeforeCommitRef.current;

    if (!isVirtualized) {
      prevNavRef.current = {
        activeDocTabId,
        activeSideTab,
        focusedNodeId: entry.focusedNodeId,
        selectedNodeId: entry.selectedNodeId,
        visibleCount: visibleRows.length,
        viewportHeight: metrics.viewportHeight,
      };
      if (effectiveTreeFocus && entry.focusedNodeId !== null) {
        const el = treeRef.current.querySelector<HTMLElement>(
          `[data-node-id="${entry.focusedNodeId}"]`,
        );
        if (el) {
          if (document.activeElement !== el) {
            el.focus();
          }
          el.scrollIntoView({ block: 'nearest' });
        }
        if (!treeHasFocus) {
          store.setTreeHasFocus(true);
        }
        return;
      }

      if (!effectiveTreeFocus && entry.selectedNodeId !== null) {
        const selectedEl = treeRef.current.querySelector<HTMLElement>(
          `[data-node-id="${entry.selectedNodeId}"]`,
        );
        selectedEl?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }

    const parentEl = containerRef.current?.parentElement ?? null;
    const scrollEl = parentEl instanceof HTMLElement ? parentEl : null;
    let measured = measureViewportMetrics(scrollEl, stageRef.current);

    const prev = prevNavRef.current;
    const becameVisible =
      prev === null ||
      prev.activeSideTab !== 'outline' ||
      (prev.viewportHeight <= 0 && measured.viewportHeight > 0);
    const tabChanged = prev === null || prev.activeDocTabId !== activeDocTabId;
    const countChanged = prev === null || prev.visibleCount !== visibleRows.length;
    const focusChanged = prev === null || prev.focusedNodeId !== entry.focusedNodeId;
    const selectionChanged = prev === null || prev.selectedNodeId !== entry.selectedNodeId;

    let targetScrollRowIndex = -1;
    if (effectiveTreeFocus && (focusChanged || becameVisible || tabChanged || countChanged)) {
      targetScrollRowIndex = safeRovingIndex;
    } else if (
      !effectiveTreeFocus &&
      (selectionChanged || becameVisible || tabChanged || countChanged) &&
      entry.selectedNodeId !== null
    ) {
      targetScrollRowIndex = visibleRows.findIndex((row) => row.node.id === entry.selectedNodeId);
    }

    if (scrollEl && targetScrollRowIndex >= 0 && measured.viewportHeight > 0) {
      const nextScrollTop = computeScrollTopForOutlineRow({
        rowIndex: targetScrollRowIndex,
        totalCount: visibleRows.length,
        currentScrollTop: measured.scrollTop,
        viewportHeight: measured.viewportHeight,
        rowHeight: OUTLINE_ROW_HEIGHT_PX,
        stageOffsetTop: measured.stageOffsetTop,
      });
      if (nextScrollTop !== null && Math.abs(nextScrollTop - scrollEl.scrollTop) >= 0.5) {
        scrollEl.scrollTop = nextScrollTop;
        measured = measureViewportMetrics(scrollEl, stageRef.current);
      }
    }

    prevNavRef.current = {
      activeDocTabId,
      activeSideTab,
      focusedNodeId: entry.focusedNodeId,
      selectedNodeId: entry.selectedNodeId,
      visibleCount: visibleRows.length,
      viewportHeight: measured.viewportHeight,
    };

    if (metricsDiffer(metrics, measured)) {
      setMetrics(measured);
    }

    if (effectiveTreeFocus && entry.focusedNodeId !== null) {
      const el = treeRef.current.querySelector<HTMLElement>(
        `[data-node-id="${entry.focusedNodeId}"]`,
      );
      if (el && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      if (!treeHasFocus) {
        store.setTreeHasFocus(true);
      }
    }
  });

  if (entry.isLoading && nodes.length === 0) {
    isCommittingRenderRef.current = false;
    return (
      <div class="outline-status" role="status">
        {t('outline.loading')}
      </div>
    );
  }

  const statusInfo = getStatusMessage(state, t);
  if (statusInfo !== null) {
    isCommittingRenderRef.current = false;
    return (
      <div class={`outline-status${statusInfo.isError ? ' is-invalid' : ''}`} role="status">
        {statusInfo.text}
      </div>
    );
  }

  const handleItemKeyDown = (event: KeyboardEvent): void => {
    const result = store.handleTreeKeyDown(event.key);
    if (!result.handled) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (result.activateOffset !== null) {
      onSelectOffset(result.activateOffset);
    }
  };

  const handleItemClick = (event: MouseEvent, nodeId: number): void => {
    event.stopPropagation();
    const target = event.target;
    if (target instanceof Element && target.closest('[data-outline-toggle]') !== null) {
      store.toggleNodeExpanded(nodeId);
      if (event.currentTarget instanceof HTMLElement) {
        event.currentTarget.focus();
      }
      return;
    }
    const offset = store.activateNode(nodeId);
    if (offset !== null) {
      onSelectOffset(offset);
    }
  };

  const renderTreeItem = (
    row: VisibleOutlineRow,
    options: { readonly isPinnedOutside: boolean; readonly virtualized: boolean },
  ): JSX.Element => {
    const { node, level, setSize, posInSet, hasChildren, isExpanded } = row;
    const isSelected = entry.selectedNodeId === node.id;
    const isFocused = rovingTargetId === node.id;
    const labelId = `outline-label-${node.id}`;
    const rowTitle = options.virtualized
      ? node.namespaceURI
        ? `${node.qname} — ${node.namespaceURI}`
        : node.qname
      : node.namespaceURI || undefined;

    return (
      <li
        key={node.id}
        {...(options.isPinnedOutside ? { ref: pinnedItemRef } : {})}
        id={`outline-node-${node.id}`}
        class={`outline-item ${getOutlineDepthClass(level)}${
          options.isPinnedOutside ? ' is-pinned-outside' : ''
        }`}
        role="treeitem"
        data-node-id={String(node.id)}
        data-start-offset={String(node.startOffset)}
        aria-labelledby={labelId}
        aria-level={level}
        aria-setsize={setSize}
        aria-posinset={posInSet}
        aria-selected={isSelected ? 'true' : 'false'}
        tabIndex={isFocused ? 0 : -1}
        {...(hasChildren ? { 'aria-expanded': isExpanded ? 'true' : 'false' } : {})}
        onKeyDown={handleItemKeyDown}
        onClick={(event) => handleItemClick(event, node.id)}
      >
        <div
          class={`outline-row${isSelected ? ' is-selected' : ''}`}
          {...(rowTitle ? { title: rowTitle } : {})}
        >
          <span
            class={`outline-toggle${
              hasChildren ? (isExpanded ? ' is-expanded' : ' is-collapsed') : ' is-leaf'
            }`}
            aria-hidden="true"
            {...(hasChildren ? { 'data-outline-toggle': String(node.id) } : {})}
          >
            {hasChildren ? <span class="outline-caret" /> : null}
          </span>
          <span id={labelId} class="outline-qname">
            {node.qname}
          </span>
        </div>
      </li>
    );
  };

  if (!isVirtualized) {
    return (
      <div class="outline-container">
        {state.kind === 'truncated' ? (
          <div class="outline-truncated-banner" role="status">
            {t('outline.truncated', { shown: nodes.length })}
          </div>
        ) : null}
        <ul ref={treeRef} class="outline-tree" role="tree" aria-label={t('outline.treeLabel')}>
          {visibleRows.map((row) =>
            renderTreeItem(row, { isPinnedOutside: false, virtualized: false }),
          )}
        </ul>
      </div>
    );
  }

  const virtualItems: Array<{
    readonly row: VisibleOutlineRow;
    readonly isPinnedOutside: boolean;
  }> = [];

  if (virtualWindow.pinnedBeforeIndex !== null) {
    const pinnedRow = visibleRows[virtualWindow.pinnedBeforeIndex];
    if (pinnedRow) {
      virtualItems.push({ row: pinnedRow, isPinnedOutside: true });
    }
  }
  for (let idx = virtualWindow.startIndex; idx <= virtualWindow.endIndex; idx += 1) {
    const row = visibleRows[idx];
    if (row) {
      virtualItems.push({ row, isPinnedOutside: false });
    }
  }
  if (virtualWindow.pinnedAfterIndex !== null) {
    const pinnedRow = visibleRows[virtualWindow.pinnedAfterIndex];
    if (pinnedRow) {
      virtualItems.push({ row: pinnedRow, isPinnedOutside: true });
    }
  }

  return (
    <div ref={containerRef} class="outline-container">
      {state.kind === 'truncated' ? (
        <div class="outline-truncated-banner" role="status">
          {t('outline.truncated', { shown: nodes.length })}
        </div>
      ) : null}
      <div ref={stageRef} class="outline-virtual-stage">
        <div ref={topSpacerRef} class="outline-spacer outline-spacer-top" aria-hidden="true" />
        <ul
          ref={treeRef}
          class="outline-tree is-virtualized"
          role="tree"
          aria-label={t('outline.treeLabel')}
        >
          {virtualItems.map(({ row, isPinnedOutside }) =>
            renderTreeItem(row, { isPinnedOutside, virtualized: true }),
          )}
        </ul>
        <div
          ref={bottomSpacerRef}
          class="outline-spacer outline-spacer-bottom"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
