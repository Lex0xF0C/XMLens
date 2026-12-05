/** Tab switching, creation, and closing. */
import {
  activateTab,
  closeTab,
  createNewTab,
  findTabById,
  getActiveTab,
  getTabBaseName,
  shouldConfirmTabClose,
  updateTab,
} from '../tabsModel';
import type { AppActions, AppContext } from './context';

export function createTabActions(
  ctx: AppContext,
): Pick<
  AppActions,
  'switchToTab' | 'createAndActivateBlankTab' | 'performCloseTab' | 'requestCloseTab'
> {
  const { state, actions } = ctx;
  const { closeTabDialog, closeTabKeepBtn } = ctx.dom;
  const {
    workerClient,
    xpathWorkerClient,
    analysisWorkerClient,
    statsWorkerClient,
    treemapWorkerClient,
  } = ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  /** Huge tabs have no outline/treemap; streaming statistics are their only analysis. */
  const scheduleHugeStatsIfNeeded = (tabId: string): void => {
    if (outlineStore.activeSideTab.value !== 'stats') {
      return;
    }
    const statsKind = statsStore.getEntry(tabId).statsState.kind;
    if (
      state.pendingStatsTabIds.delete(tabId) ||
      state.staleStatsTabIds.has(tabId) ||
      (statsKind !== 'ok' && statsKind !== 'truncated')
    ) {
      actions.scheduleStatsBuildForTab(tabId, '', 0);
    }
  };

  function switchToTab(targetTabId: string): void {
    if (
      targetTabId === state.tabsManager.activeTabId ||
      !findTabById(state.tabsManager, targetTabId)
    ) {
      return;
    }
    const prevTabId = state.tabsManager.activeTabId;
    actions.saveActiveEditorSnapshot();
    actions.suspendPendingTimersForTab(prevTabId);

    state.tabsManager = activateTab(state.tabsManager, targetTabId);
    outlineStore.setActiveDocTab(targetTabId);
    statsStore.setActiveDocTab(targetTabId);
    treemapStore.setActiveDocTab(targetTabId);
    let nextTab = getActiveTab(state.tabsManager);
    if (nextTab.editorState === null && state.editor) {
      const emptyState = state.editor.createEmptyState('');
      state.tabsManager = updateTab(state.tabsManager, nextTab.id, (tab) => ({
        ...tab,
        editorState: emptyState,
      }));
      nextTab = getActiveTab(state.tabsManager);
    }
    if (nextTab.editorState && state.editor) {
      state.editor.setState(nextTab.editorState);
    }

    actions.renderTabBar();
    actions.updateStatusViews();

    if (state.pendingRecheckTabIds.delete(nextTab.id)) {
      state.pendingOutlineTabIds.delete(nextTab.id);
      state.pendingStatsTabIds.delete(nextTab.id);
      state.pendingTreemapTabIds.delete(nextTab.id);
      const text = state.editor?.getText() ?? '';
      if (nextTab.loadedFileBytes !== null && !nextTab.documentEditState.isModifiedSinceLoad) {
        void actions.runWorkerCheckForTab(nextTab.id, text, {
          ...(nextTab.documentEditState.lastAssumedEncoding !== undefined
            ? { assumedEncoding: nextTab.documentEditState.lastAssumedEncoding }
            : {}),
          preDiagnostics: nextTab.documentEditState.lastPreDiagnostics,
        });
      } else {
        void actions.runWorkerCheckForTab(nextTab.id, text);
      }
    } else if (
      nextTab.validationStatus.kind === 'checked' &&
      nextTab.validationStatus.result.wellFormed
    ) {
      actions.scheduleXPathLookupForTab(nextTab.id, 0);
      const outlineKind = outlineStore.getEntry(nextTab.id).outlineState.kind;
      if (
        state.pendingOutlineTabIds.delete(nextTab.id) ||
        (outlineKind !== 'ok' && outlineKind !== 'truncated')
      ) {
        actions.scheduleOutlineBuildForTab(nextTab.id, state.editor?.getText() ?? '', 0);
      } else {
        outlineStore.syncFromCaretOffset(nextTab.id, state.editor?.headOffset() ?? 0);
      }
      if (outlineStore.activeSideTab.value === 'stats') {
        const statsKind = statsStore.getEntry(nextTab.id).statsState.kind;
        if (
          state.pendingStatsTabIds.delete(nextTab.id) ||
          state.staleStatsTabIds.has(nextTab.id) ||
          (statsKind !== 'ok' && statsKind !== 'truncated')
        ) {
          actions.scheduleStatsBuildForTab(nextTab.id, state.editor?.getText() ?? '', 0);
        }
      }
      const treemapKind = treemapStore.getEntry(nextTab.id).treemapState.kind;
      if (outlineStore.activeSideTab.value === 'treemap') {
        if (
          state.pendingTreemapTabIds.delete(nextTab.id) ||
          state.staleTreemapTabIds.has(nextTab.id) ||
          treemapKind !== 'ok'
        ) {
          actions.scheduleTreemapBuildForTab(nextTab.id, state.editor?.getText() ?? '', 0);
        } else {
          treemapStore.syncFromCaretOffset(nextTab.id, state.editor?.headOffset() ?? 0);
        }
      } else if (treemapKind === 'ok') {
        treemapStore.syncFromCaretOffset(nextTab.id, state.editor?.headOffset() ?? 0);
      }
    } else if (nextTab.validationStatus.kind === 'huge') {
      scheduleHugeStatsIfNeeded(nextTab.id);
    }
  }

  const createAndActivateBlankTab = (): void => {
    actions.saveActiveEditorSnapshot();
    actions.suspendPendingTimersForTab(state.tabsManager.activeTabId);

    const created = createNewTab(state.tabsManager);
    state.tabsManager = created.manager;
    outlineStore.setActiveDocTab(created.tab.id);
    statsStore.setActiveDocTab(created.tab.id);
    treemapStore.setActiveDocTab(created.tab.id);
    if (state.editor) {
      const emptyState = state.editor.createEmptyState('');
      state.tabsManager = updateTab(state.tabsManager, created.tab.id, (tab) => ({
        ...tab,
        editorState: emptyState,
      }));
      state.editor.setState(emptyState);
    }
    actions.renderTabBar();
    actions.updateStatusViews();
  };

  const performCloseTab = (targetTabId: string): void => {
    if (!findTabById(state.tabsManager, targetTabId)) {
      return;
    }
    actions.saveActiveEditorSnapshot();
    const wasActive = targetTabId === state.tabsManager.activeTabId;
    if (wasActive) {
      actions.clearDebounce();
      actions.clearXPathDebounce();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      workerClient.cancel();
      xpathWorkerClient.cancel();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
    }
    state.xsdResults.delete(targetTabId);
    state.xsdRunSeq.delete(targetTabId);
    state.dtdResults.delete(targetTabId);
    state.dtdRunSeq.delete(targetTabId);
    state.schematronResults.delete(targetTabId);
    state.schematronRunSeq.delete(targetTabId);
    state.projectBindings.delete(targetTabId);
    state.pendingRecheckTabIds.delete(targetTabId);
    state.pendingOutlineTabIds.delete(targetTabId);
    state.pendingStatsTabIds.delete(targetTabId);
    state.staleStatsTabIds.delete(targetTabId);
    state.pendingTreemapTabIds.delete(targetTabId);
    state.staleTreemapTabIds.delete(targetTabId);

    state.tabsManager = closeTab(state.tabsManager, targetTabId);
    outlineStore.removeTab(targetTabId);
    statsStore.removeTab(targetTabId);
    treemapStore.removeTab(targetTabId);
    let nextActive = getActiveTab(state.tabsManager);
    outlineStore.setActiveDocTab(nextActive.id);
    statsStore.setActiveDocTab(nextActive.id);
    treemapStore.setActiveDocTab(nextActive.id);
    if (wasActive) {
      if (nextActive.editorState === null && state.editor) {
        const emptyState = state.editor.createEmptyState('');
        state.tabsManager = updateTab(state.tabsManager, nextActive.id, (tab) => ({
          ...tab,
          editorState: emptyState,
        }));
        nextActive = getActiveTab(state.tabsManager);
      }
      if (nextActive.editorState && state.editor) {
        state.editor.setState(nextActive.editorState);
      }
    }

    actions.renderTabBar();
    actions.updateStatusViews();

    if (wasActive && state.pendingRecheckTabIds.delete(nextActive.id)) {
      state.pendingOutlineTabIds.delete(nextActive.id);
      state.pendingStatsTabIds.delete(nextActive.id);
      state.pendingTreemapTabIds.delete(nextActive.id);
      void actions.runWorkerCheckForTab(nextActive.id, state.editor?.getText() ?? '');
    } else if (
      wasActive &&
      nextActive.validationStatus.kind === 'checked' &&
      nextActive.validationStatus.result.wellFormed
    ) {
      const outlineKind = outlineStore.getEntry(nextActive.id).outlineState.kind;
      if (
        state.pendingOutlineTabIds.delete(nextActive.id) ||
        (outlineKind !== 'ok' && outlineKind !== 'truncated')
      ) {
        actions.scheduleOutlineBuildForTab(nextActive.id, state.editor?.getText() ?? '', 0);
      } else {
        outlineStore.syncFromCaretOffset(nextActive.id, state.editor?.headOffset() ?? 0);
      }
      if (outlineStore.activeSideTab.value === 'stats') {
        const statsKind = statsStore.getEntry(nextActive.id).statsState.kind;
        if (
          state.pendingStatsTabIds.delete(nextActive.id) ||
          state.staleStatsTabIds.has(nextActive.id) ||
          (statsKind !== 'ok' && statsKind !== 'truncated')
        ) {
          actions.scheduleStatsBuildForTab(nextActive.id, state.editor?.getText() ?? '', 0);
        }
      }
      const treemapKind = treemapStore.getEntry(nextActive.id).treemapState.kind;
      if (outlineStore.activeSideTab.value === 'treemap') {
        if (
          state.pendingTreemapTabIds.delete(nextActive.id) ||
          state.staleTreemapTabIds.has(nextActive.id) ||
          treemapKind !== 'ok'
        ) {
          actions.scheduleTreemapBuildForTab(nextActive.id, state.editor?.getText() ?? '', 0);
        } else {
          treemapStore.syncFromCaretOffset(nextActive.id, state.editor?.headOffset() ?? 0);
        }
      } else if (treemapKind === 'ok') {
        treemapStore.syncFromCaretOffset(nextActive.id, state.editor?.headOffset() ?? 0);
      }
    } else if (wasActive && nextActive.validationStatus.kind === 'huge') {
      scheduleHugeStatsIfNeeded(nextActive.id);
    }
  };

  function requestCloseTab(targetTabId: string, returnFocusEl?: HTMLElement | null): void {
    actions.saveActiveEditorSnapshot();
    const targetTab = findTabById(state.tabsManager, targetTabId);
    if (!targetTab) {
      return;
    }

    if (!shouldConfirmTabClose(targetTab)) {
      performCloseTab(targetTabId);
      return;
    }

    state.pendingCloseTabId = targetTabId;
    state.pendingCloseTabName = getTabBaseName(targetTab);
    state.pendingCloseReturnFocusEl = returnFocusEl ?? null;
    state.restoreFocusOnCloseCancel = true;
    actions.updateCloseTabDialogLocaleText();
    if (!closeTabDialog.open) {
      closeTabDialog.showModal();
      closeTabKeepBtn.focus();
    }
  }
  return {
    switchToTab,
    createAndActivateBlankTab,
    performCloseTab,
    requestCloseTab,
  };
}
