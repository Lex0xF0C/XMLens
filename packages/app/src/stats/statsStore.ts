import { batch, computed, signal, type ReadonlySignal } from '@preact/signals';
import type { LocaleCode } from '@xmlens/core';
import type { WorkerStatsCallResult } from '@xmlens/workers';
import type { ValidationStatus } from '../validationView';
import {
  applyStatsResultToEntry,
  createInitialTabStatsEntry,
  statsStateFromValidationStatus,
  statsStateFromWorkerOutcome,
  type TabStatsEntry,
  type TabStatsState,
} from './statsModel';

export interface StatsStoreOptions {
  readonly initialTabId?: string;
  readonly initialLocale?: LocaleCode;
}

export interface StatsStore {
  readonly locale: ReadonlySignal<LocaleCode>;
  readonly activeDocTabId: ReadonlySignal<string>;
  readonly activeEntry: ReadonlySignal<TabStatsEntry>;
  readonly activeStatsState: ReadonlySignal<TabStatsState>;

  getEntry(tabId: string): TabStatsEntry;
  setLocale(locale: LocaleCode): void;
  setActiveDocTab(tabId: string): void;
  removeTab(tabId: string): void;

  beginRequest(tabId: string): number;
  invalidateTab(tabId: string): number;
  finishCancelledOrDiscarded(tabId: string): void;
  applyWorkerOutcome(tabId: string, outcome: WorkerStatsCallResult): void;
  applyValidationStatus(tabId: string, status: ValidationStatus): void;
}

/**
 * Reactive `@preact/signals` store managing per-tab structural XML statistics state and locale
 * without holding DOM references.
 */
export function createStatsStore(options?: StatsStoreOptions): StatsStore {
  const initialTabId = options?.initialTabId ?? 'tab-1';
  const locale = signal<LocaleCode>(options?.initialLocale ?? 'en');
  const activeDocTabId = signal<string>(initialTabId);
  const entriesByTab = signal<ReadonlyMap<string, TabStatsEntry>>(
    new Map([[initialTabId, createInitialTabStatsEntry()]]),
  );

  const activeEntry = computed<TabStatsEntry>(
    () => entriesByTab.value.get(activeDocTabId.value) ?? createInitialTabStatsEntry(),
  );

  const activeStatsState = computed<TabStatsState>(() => activeEntry.value.statsState);

  const getEntry = (tabId: string): TabStatsEntry =>
    entriesByTab.value.get(tabId) ?? createInitialTabStatsEntry();

  const updateTabEntry = (
    tabId: string,
    updater: (current: TabStatsEntry) => TabStatsEntry,
  ): void => {
    const prevMap = entriesByTab.value;
    const current = prevMap.get(tabId) ?? createInitialTabStatsEntry();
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
    activeEntry,
    activeStatsState,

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
          nextMap.set(tabId, createInitialTabStatsEntry());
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

    beginRequest(tabId: string): number {
      let epoch = 0;
      updateTabEntry(tabId, (current) => {
        epoch = current.statsEpoch + 1;
        return {
          ...current,
          statsEpoch: epoch,
          isLoading: true,
        };
      });
      return epoch;
    },

    invalidateTab(tabId: string): number {
      let epoch = 0;
      updateTabEntry(tabId, (current) => {
        epoch = current.statsEpoch + 1;
        return {
          ...current,
          statsEpoch: epoch,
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

    applyWorkerOutcome(tabId: string, outcome: WorkerStatsCallResult): void {
      const nextState = statsStateFromWorkerOutcome(outcome);
      if (!nextState) {
        updateTabEntry(tabId, (current) =>
          current.isLoading ? { ...current, isLoading: false } : current,
        );
        return;
      }
      updateTabEntry(tabId, (current) => applyStatsResultToEntry(current, nextState));
    },

    applyValidationStatus(tabId: string, status: ValidationStatus): void {
      const mapped = statsStateFromValidationStatus(status);
      if (!mapped) {
        return;
      }
      updateTabEntry(tabId, (current) =>
        applyStatsResultToEntry(
          {
            ...current,
            statsEpoch: current.statsEpoch + 1,
          },
          mapped,
        ),
      );
    },
  };
}
