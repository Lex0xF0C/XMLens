import { batch, computed, signal, type ReadonlySignal } from '@preact/signals';
import type { LocaleCode } from '@xmlens/core';
import type { WorkerOutlineCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';
import {
  activateOutlineNode,
  applyOutlineResultToEntry,
  buildOutlineTreeMeta,
  createInitialTabOutlineEntry,
  flattenVisibleOutlineRows,
  getOutlineNodesList,
  handleOutlineTreeKeyDown,
  outlineStateFromValidationStatus,
  outlineStateFromWorkerOutcome,
  syncEntrySelectionFromOffset,
  toggleOutlineNodeExpanded,
  type OutlineSourceSignature,
  type OutlineTreeNodeMeta,
  type TabOutlineEntry,
  type TabOutlineState,
  type VisibleOutlineRow,
} from './outlineTreeModel';

export type SideInspectorTab = 'diagnostics' | 'outline' | 'stats' | 'treemap' | 'xpath';

export interface OutlineStoreOptions {
  readonly initialTabId?: string;
  readonly initialLocale?: LocaleCode;
  readonly initialSideTab?: SideInspectorTab;
}

export interface OutlineStore {
  readonly activeSideTab: ReadonlySignal<SideInspectorTab>;
  readonly locale: ReadonlySignal<LocaleCode>;
  readonly activeDocTabId: ReadonlySignal<string>;
  readonly treeHasFocus: ReadonlySignal<boolean>;
  readonly activeEntry: ReadonlySignal<TabOutlineEntry>;
  readonly activeOutlineState: ReadonlySignal<TabOutlineState>;
  readonly activeTreeMeta: ReadonlySignal<readonly OutlineTreeNodeMeta[]>;
  readonly activeVisibleRows: ReadonlySignal<readonly VisibleOutlineRow[]>;

  getEntry(tabId: string): TabOutlineEntry;
  setActiveSideTab(tab: SideInspectorTab): void;
  setLocale(locale: LocaleCode): void;
  setActiveDocTab(tabId: string): void;
  removeTab(tabId: string): void;
  setTreeHasFocus(hasFocus: boolean): void;

  beginRequest(tabId: string): number;
  invalidateTab(tabId: string): number;
  finishCancelledOrDiscarded(tabId: string): void;
  applyWorkerOutcome(
    tabId: string,
    outcome: WorkerOutlineCallResult,
    options?: {
      readonly resetExpanded?: boolean;
      readonly sourceSignature?: OutlineSourceSignature | null;
    },
  ): void;
  applyValidationStatus(
    tabId: string,
    status: ValidationStatus,
    options?: { readonly resetExpanded?: boolean },
  ): void;
  syncFromCaretOffset(tabId: string, offset: number): void;
  toggleNodeExpanded(nodeId: number): void;
  activateNode(nodeId: number): number | null;
  handleTreeKeyDown(key: string): {
    readonly activateOffset: number | null;
    readonly handled: boolean;
  };
}

/**
 * Reactive `@preact/signals` store managing per-tab outline state, ARIA tree expansion/selection,
 * active inspector tab, and locale without holding DOM references.
 */
export function createOutlineStore(options?: OutlineStoreOptions): OutlineStore {
  const initialTabId = options?.initialTabId ?? 'tab-1';
  const activeSideTab = signal<SideInspectorTab>(options?.initialSideTab ?? 'diagnostics');
  const locale = signal<LocaleCode>(options?.initialLocale ?? 'en');
  const activeDocTabId = signal<string>(initialTabId);
  const treeHasFocus = signal<boolean>(false);
  const entriesByTab = signal<ReadonlyMap<string, TabOutlineEntry>>(
    new Map([[initialTabId, createInitialTabOutlineEntry()]]),
  );

  const activeEntry = computed<TabOutlineEntry>(
    () => entriesByTab.value.get(activeDocTabId.value) ?? createInitialTabOutlineEntry(),
  );

  const activeOutlineState = computed<TabOutlineState>(() => activeEntry.value.outlineState);

  const activeTreeMeta = computed<readonly OutlineTreeNodeMeta[]>(() => {
    const nodes = getOutlineNodesList(activeOutlineState.value);
    return nodes.length > 0 ? buildOutlineTreeMeta(nodes) : [];
  });

  const activeVisibleRows = computed<readonly VisibleOutlineRow[]>(() => {
    const entry = activeEntry.value;
    const nodes = getOutlineNodesList(entry.outlineState);
    if (nodes.length === 0) {
      return [];
    }
    return flattenVisibleOutlineRows(nodes, entry.expandedIds, activeTreeMeta.value);
  });

  const getEntry = (tabId: string): TabOutlineEntry =>
    entriesByTab.value.get(tabId) ?? createInitialTabOutlineEntry();

  const updateTabEntry = (
    tabId: string,
    updater: (current: TabOutlineEntry) => TabOutlineEntry,
  ): void => {
    const prevMap = entriesByTab.value;
    const current = prevMap.get(tabId) ?? createInitialTabOutlineEntry();
    const next = updater(current);
    if (next === current && prevMap.has(tabId)) {
      return;
    }
    const nextMap = new Map(prevMap);
    nextMap.set(tabId, next);
    entriesByTab.value = nextMap;
  };

  return {
    activeSideTab,
    locale,
    activeDocTabId,
    treeHasFocus,
    activeEntry,
    activeOutlineState,
    activeTreeMeta,
    activeVisibleRows,

    getEntry,

    setActiveSideTab(tab: SideInspectorTab): void {
      if (activeSideTab.value !== tab) {
        activeSideTab.value = tab;
      }
    },

    setLocale(nextLocale: LocaleCode): void {
      if (locale.value !== nextLocale) {
        locale.value = nextLocale;
      }
    },

    setActiveDocTab(tabId: string): void {
      batch(() => {
        if (!entriesByTab.value.has(tabId)) {
          const nextMap = new Map(entriesByTab.value);
          nextMap.set(tabId, createInitialTabOutlineEntry());
          entriesByTab.value = nextMap;
        }
        activeDocTabId.value = tabId;
      });
    },

    removeTab(tabId: string): void {
      if (!entriesByTab.value.has(tabId)) {
        return;
      }
      const nextMap = new Map(entriesByTab.value);
      nextMap.delete(tabId);
      entriesByTab.value = nextMap;
    },

    setTreeHasFocus(hasFocus: boolean): void {
      if (treeHasFocus.value !== hasFocus) {
        treeHasFocus.value = hasFocus;
      }
    },

    beginRequest(tabId: string): number {
      let epoch = 0;
      updateTabEntry(tabId, (current) => {
        epoch = current.outlineEpoch + 1;
        return {
          ...current,
          outlineEpoch: epoch,
          isLoading: true,
        };
      });
      return epoch;
    },

    invalidateTab(tabId: string): number {
      let epoch = 0;
      updateTabEntry(tabId, (current) => {
        epoch = current.outlineEpoch + 1;
        return {
          ...current,
          outlineEpoch: epoch,
          isLoading: false,
        };
      });
      return epoch;
    },

    finishCancelledOrDiscarded(tabId: string): void {
      updateTabEntry(tabId, (current) =>
        current.isLoading ? { ...current, isLoading: false } : current,
      );
    },

    applyWorkerOutcome(
      tabId: string,
      outcome: WorkerOutlineCallResult,
      applyOptions?: {
        readonly resetExpanded?: boolean;
        readonly sourceSignature?: OutlineSourceSignature | null;
      },
    ): void {
      const nextState = outlineStateFromWorkerOutcome(outcome);
      if (!nextState) {
        updateTabEntry(tabId, (current) =>
          current.isLoading ? { ...current, isLoading: false } : current,
        );
        return;
      }
      updateTabEntry(tabId, (current) =>
        applyOutlineResultToEntry(current, nextState, applyOptions),
      );
    },

    applyValidationStatus(
      tabId: string,
      status: ValidationStatus,
      applyOptions?: { readonly resetExpanded?: boolean },
    ): void {
      const mapped = outlineStateFromValidationStatus(status);
      if (!mapped) {
        return;
      }
      updateTabEntry(tabId, (current) =>
        applyOutlineResultToEntry(
          {
            ...current,
            outlineEpoch: current.outlineEpoch + 1,
          },
          mapped,
          applyOptions,
        ),
      );
    },

    syncFromCaretOffset(tabId: string, offset: number): void {
      updateTabEntry(tabId, (current) =>
        syncEntrySelectionFromOffset(current, offset, {
          treeHasFocus: treeHasFocus.value,
        }),
      );
    },

    toggleNodeExpanded(nodeId: number): void {
      updateTabEntry(activeDocTabId.value, (current) => toggleOutlineNodeExpanded(current, nodeId));
    },

    activateNode(nodeId: number): number | null {
      let offset: number | null = null;
      updateTabEntry(activeDocTabId.value, (current) => {
        const result = activateOutlineNode(current, nodeId);
        offset = result.offset;
        return result.nextEntry;
      });
      return offset;
    },

    handleTreeKeyDown(key: string): {
      readonly activateOffset: number | null;
      readonly handled: boolean;
    } {
      let outcome = { activateOffset: null as number | null, handled: false };
      const tabId = activeDocTabId.value;
      const meta = activeTreeMeta.value;
      updateTabEntry(tabId, (current) => {
        const res = handleOutlineTreeKeyDown(current, key, meta);
        outcome = { activateOffset: res.activateNodeOffset, handled: res.handled };
        return res.nextEntry;
      });
      return outcome;
    },
  };
}
