import { batch, computed, signal, type ReadonlySignal } from '@preact/signals';
import type { LocaleCode } from '@xmlens/core';
import type { TreemapOptions } from '@xmlens/viz';
import type { WorkerOutlineCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';
import {
  activateTreemapNode,
  applyTreemapResultToEntry,
  createInitialTabTreemapEntry,
  handleTreemapKeyDown,
  syncTreemapSelectionFromOffset,
  treemapStateFromValidationStatus,
  treemapStateFromWorkerOutcome,
  type TabTreemapEntry,
  type TabTreemapState,
} from './treemapModel';

export interface TreemapStoreOptions {
  readonly initialTabId?: string;
  readonly initialLocale?: LocaleCode;
  readonly layoutOptions?: TreemapOptions;
}

export interface TreemapStore {
  readonly locale: ReadonlySignal<LocaleCode>;
  readonly activeDocTabId: ReadonlySignal<string>;
  readonly treemapHasFocus: ReadonlySignal<boolean>;
  readonly activeEntry: ReadonlySignal<TabTreemapEntry>;
  readonly activeTreemapState: ReadonlySignal<TabTreemapState>;

  getEntry(tabId: string): TabTreemapEntry;
  setLocale(locale: LocaleCode): void;
  setActiveDocTab(tabId: string): void;
  removeTab(tabId: string): void;
  setTreemapHasFocus(hasFocus: boolean): void;

  beginRequest(tabId: string): number;
  invalidateTab(tabId: string): number;
  finishCancelledOrDiscarded(tabId: string): void;
  applyWorkerOutcome(tabId: string, outcome: WorkerOutlineCallResult): void;
  applyValidationStatus(tabId: string, status: ValidationStatus): void;
  syncFromCaretOffset(tabId: string, offset: number): void;
  activateNode(nodeId: number): number | null;
  handleCanvasKeyDown(key: string): {
    readonly activateOffset: number | null;
    readonly handled: boolean;
  };
}

/**
 * Reactive `@preact/signals` store managing per-tab treemap layouts and focus/selection state.
 */
export function createTreemapStore(options?: TreemapStoreOptions): TreemapStore {
  const initialTabId = options?.initialTabId ?? 'tab-1';
  const locale = signal<LocaleCode>(options?.initialLocale ?? 'en');
  const activeDocTabId = signal<string>(initialTabId);
  const treemapHasFocus = signal<boolean>(false);
  const entriesByTab = signal<ReadonlyMap<string, TabTreemapEntry>>(
    new Map([[initialTabId, createInitialTabTreemapEntry()]]),
  );

  const activeEntry = computed<TabTreemapEntry>(
    () => entriesByTab.value.get(activeDocTabId.value) ?? createInitialTabTreemapEntry(),
  );

  const activeTreemapState = computed<TabTreemapState>(() => activeEntry.value.treemapState);

  const getEntry = (tabId: string): TabTreemapEntry =>
    entriesByTab.value.get(tabId) ?? createInitialTabTreemapEntry();

  const updateTabEntry = (
    tabId: string,
    updater: (current: TabTreemapEntry) => TabTreemapEntry,
  ): void => {
    const prevMap = entriesByTab.value;
    const current = prevMap.get(tabId) ?? createInitialTabTreemapEntry();
    const next = updater(current);
    if (next === current && prevMap.has(tabId)) {
      return;
    }
    const nextMap = new Map(prevMap);
    nextMap.set(tabId, next);
    entriesByTab.value = nextMap;
  };

  return {
    locale,
    activeDocTabId,
    treemapHasFocus,
    activeEntry,
    activeTreemapState,

    getEntry,

    setLocale(nextLocale: LocaleCode): void {
      if (locale.value !== nextLocale) {
        locale.value = nextLocale;
      }
    },

    setActiveDocTab(tabId: string): void {
      batch(() => {
        if (!entriesByTab.value.has(tabId)) {
          const nextMap = new Map(entriesByTab.value);
          nextMap.set(tabId, createInitialTabTreemapEntry());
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

    setTreemapHasFocus(hasFocus: boolean): void {
      if (treemapHasFocus.value !== hasFocus) {
        treemapHasFocus.value = hasFocus;
      }
    },

    beginRequest(tabId: string): number {
      let epoch = 0;
      updateTabEntry(tabId, (current) => {
        epoch = current.treemapEpoch + 1;
        return {
          ...current,
          treemapEpoch: epoch,
          isLoading: true,
        };
      });
      return epoch;
    },

    invalidateTab(tabId: string): number {
      let epoch = 0;
      updateTabEntry(tabId, (current) => {
        epoch = current.treemapEpoch + 1;
        return {
          ...current,
          treemapEpoch: epoch,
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

    applyWorkerOutcome(tabId: string, outcome: WorkerOutlineCallResult): void {
      const nextState = treemapStateFromWorkerOutcome(outcome, options?.layoutOptions);
      if (!nextState) {
        updateTabEntry(tabId, (current) =>
          current.isLoading ? { ...current, isLoading: false } : current,
        );
        return;
      }
      updateTabEntry(tabId, (current) => applyTreemapResultToEntry(current, nextState));
    },

    applyValidationStatus(tabId: string, status: ValidationStatus): void {
      const mapped = treemapStateFromValidationStatus(status);
      if (!mapped) {
        return;
      }
      updateTabEntry(tabId, (current) =>
        applyTreemapResultToEntry(
          {
            ...current,
            treemapEpoch: current.treemapEpoch + 1,
          },
          mapped,
        ),
      );
    },

    syncFromCaretOffset(tabId: string, offset: number): void {
      updateTabEntry(tabId, (current) =>
        syncTreemapSelectionFromOffset(current, offset, {
          treemapHasFocus: treemapHasFocus.value,
        }),
      );
    },

    activateNode(nodeId: number): number | null {
      let offset: number | null = null;
      updateTabEntry(activeDocTabId.value, (current) => {
        const res = activateTreemapNode(current, nodeId);
        offset = res.offset;
        return res.nextEntry;
      });
      return offset;
    },

    handleCanvasKeyDown(key: string): {
      readonly activateOffset: number | null;
      readonly handled: boolean;
    } {
      let outcome = { activateOffset: null as number | null, handled: false };
      updateTabEntry(activeDocTabId.value, (current) => {
        const res = handleTreemapKeyDown(current, key);
        outcome = { activateOffset: res.activateNodeOffset, handled: res.handled };
        return res.nextEntry;
      });
      return outcome;
    },
  };
}
