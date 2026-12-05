import type { LineEnding } from '@xmlens/core';
import {
  createInitialDocumentEditState,
  type DocumentEditState,
  type ValidationStatus,
} from './validationView';
import type { XPathStatusState } from './xpathCursor';

export interface TabLoadedEncodingInfo {
  readonly encoding: string;
  readonly hasBom: boolean;
}

export interface DocumentTabState<TEditorState> {
  readonly id: string;
  /** Stable session-unique document URI (`untitled:1`, `untitled:2`, ...), independent of filename. */
  readonly uri: string;
  /** Optional associated file name (does not alter `uri`). */
  readonly filename: string | null;
  readonly editorState: TEditorState | null;
  readonly loadedFileBytes: Uint8Array | null;
  readonly loadedLineEnding: LineEnding;
  readonly loadedEncodingInfo: TabLoadedEncodingInfo | null;
  /**
   * Raw size in bytes when the tab holds a Huge-tier file (`ADR-0017`): the editor is an empty
   * read-only placeholder, `loadedFileBytes` holds the file, and only streaming statistics run.
   */
  readonly hugeFileBytes: number | null;
  readonly documentEditState: DocumentEditState;
  readonly validationStatus: ValidationStatus;
  readonly xpathStatus: XPathStatusState;
  readonly isProcessing: boolean;
  readonly checkEpoch: number;
  readonly xpathEpoch: number;
}

export interface TabsManagerState<TEditorState> {
  readonly tabs: readonly DocumentTabState<TEditorState>[];
  readonly activeTabId: string;
  readonly nextUriSequence: number;
  readonly nextTabNumber: number;
}

function buildEmptyTab<TEditorState>(
  idNumber: number,
  uriSequence: number,
): DocumentTabState<TEditorState> {
  return {
    id: `tab-${idNumber}`,
    uri: `untitled:${uriSequence}`,
    filename: null,
    editorState: null,
    loadedFileBytes: null,
    loadedLineEnding: 'LF',
    loadedEncodingInfo: null,
    hugeFileBytes: null,
    documentEditState: createInitialDocumentEditState(),
    validationStatus: { kind: 'empty' },
    xpathStatus: { kind: 'none' },
    isProcessing: false,
    checkEpoch: 0,
    xpathEpoch: 0,
  };
}

/**
 * Creates the initial single-tab workbench model with stable URI `untitled:1`.
 */
export function createInitialTabsManager<TEditorState>(): TabsManagerState<TEditorState> {
  return {
    tabs: [buildEmptyTab<TEditorState>(1, 1)],
    activeTabId: 'tab-1',
    nextUriSequence: 2,
    nextTabNumber: 2,
  };
}

export function getActiveTab<TEditorState>(
  manager: TabsManagerState<TEditorState>,
): DocumentTabState<TEditorState> {
  const active = manager.tabs.find((tab) => tab.id === manager.activeTabId);
  if (active) {
    return active;
  }
  const first = manager.tabs[0];
  if (!first) {
    throw new Error('TabsManagerState invariant violated: tabs must not be empty.');
  }
  return first;
}

export function findTabById<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  tabId: string,
): DocumentTabState<TEditorState> | undefined {
  return manager.tabs.find((tab) => tab.id === tabId);
}

export function createNewTab<TEditorState>(manager: TabsManagerState<TEditorState>): {
  readonly manager: TabsManagerState<TEditorState>;
  readonly tab: DocumentTabState<TEditorState>;
} {
  const newTab = buildEmptyTab<TEditorState>(manager.nextTabNumber, manager.nextUriSequence);
  return {
    manager: {
      tabs: [...manager.tabs, newTab],
      activeTabId: newTab.id,
      nextUriSequence: manager.nextUriSequence + 1,
      nextTabNumber: manager.nextTabNumber + 1,
    },
    tab: newTab,
  };
}

export interface OpenFileTabOptions {
  readonly activeTabTextEmpty: boolean;
}

/**
 * Resolves the target tab when opening a file:
 * - Reuses the active tab if it is an untouched empty `untitled:*` buffer (preserving its `uri`).
 * - Otherwise opens and activates a new tab with a fresh `untitled:N` URI.
 * In both cases, `filename` is stored separately from `uri`.
 */
export function openTabForFile<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  filename: string,
  options: OpenFileTabOptions,
): { readonly manager: TabsManagerState<TEditorState>; readonly targetTabId: string } {
  const active = getActiveTab(manager);
  const canReuseActive =
    active.filename === null &&
    !active.documentEditState.isModifiedSinceLoad &&
    active.validationStatus.kind === 'empty' &&
    active.loadedFileBytes === null &&
    options.activeTabTextEmpty;

  if (canReuseActive) {
    const updatedTabs = manager.tabs.map((tab) =>
      tab.id === active.id ? { ...tab, filename } : tab,
    );
    return {
      manager: {
        ...manager,
        tabs: updatedTabs,
      },
      targetTabId: active.id,
    };
  }

  const created = createNewTab(manager);
  const updatedTabs = created.manager.tabs.map((tab) =>
    tab.id === created.tab.id ? { ...tab, filename } : tab,
  );
  return {
    manager: {
      ...created.manager,
      tabs: updatedTabs,
    },
    targetTabId: created.tab.id,
  };
}

export function activateTab<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  tabId: string,
): TabsManagerState<TEditorState> {
  if (manager.activeTabId === tabId || !manager.tabs.some((t) => t.id === tabId)) {
    return manager;
  }
  return {
    ...manager,
    activeTabId: tabId,
  };
}

export function updateTab<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  tabId: string,
  updater: (tab: DocumentTabState<TEditorState>) => DocumentTabState<TEditorState>,
): TabsManagerState<TEditorState> {
  const updatedTabs = manager.tabs.map((tab) => (tab.id === tabId ? updater(tab) : tab));
  return {
    ...manager,
    tabs: updatedTabs,
  };
}

/**
 * Updates a tab's display filename while preserving its immutable session `uri`.
 */
export function renameTabFilename<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  tabId: string,
  filename: string | null,
): TabsManagerState<TEditorState> {
  return updateTab(manager, tabId, (tab) => ({
    ...tab,
    filename,
  }));
}

export function shouldConfirmTabClose<TEditorState>(tab: DocumentTabState<TEditorState>): boolean {
  return tab.documentEditState.isModifiedSinceLoad;
}

/**
 * Closes `tabId`. When closing the active tab, activates the adjacent right tab (or left if last).
 * When closing the sole remaining tab, replaces it with a fresh empty `untitled:N` tab so the
 * workbench always has an active document.
 */
export function closeTab<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  tabId: string,
): TabsManagerState<TEditorState> {
  const idx = manager.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) {
    return manager;
  }

  if (manager.tabs.length === 1) {
    const replacement = buildEmptyTab<TEditorState>(manager.nextTabNumber, manager.nextUriSequence);
    return {
      tabs: [replacement],
      activeTabId: replacement.id,
      nextUriSequence: manager.nextUriSequence + 1,
      nextTabNumber: manager.nextTabNumber + 1,
    };
  }

  const remaining = manager.tabs.filter((t) => t.id !== tabId);
  const nextActiveTab =
    manager.activeTabId === tabId
      ? (remaining[Math.min(idx, remaining.length - 1)] ?? remaining[0])
      : findTabById(manager, manager.activeTabId);

  return {
    ...manager,
    tabs: remaining,
    activeTabId: nextActiveTab?.id ?? remaining[0]?.id ?? manager.activeTabId,
  };
}

export function getAdjacentTabId<TEditorState>(
  manager: TabsManagerState<TEditorState>,
  currentTabId: string,
  direction: 'prev' | 'next' | 'first' | 'last',
): string | null {
  if (manager.tabs.length === 0) {
    return null;
  }
  if (direction === 'first') {
    return manager.tabs[0]?.id ?? null;
  }
  if (direction === 'last') {
    return manager.tabs[manager.tabs.length - 1]?.id ?? null;
  }
  const currentIdx = manager.tabs.findIndex((t) => t.id === currentTabId);
  if (currentIdx < 0) {
    return manager.tabs[0]?.id ?? null;
  }
  const delta = direction === 'next' ? 1 : -1;
  const nextIdx = (currentIdx + delta + manager.tabs.length) % manager.tabs.length;
  return manager.tabs[nextIdx]?.id ?? null;
}

export function getTabBaseName<TEditorState>(tab: DocumentTabState<TEditorState>): string {
  return tab.filename ?? tab.uri;
}

export function formatTabDisplayLabel<TEditorState>(tab: DocumentTabState<TEditorState>): string {
  const base = getTabBaseName(tab);
  return tab.documentEditState.isModifiedSinceLoad ? `${base} *` : base;
}
