/** Mounts the CodeMirror editor and routes its updates into the pipelines. */
import { mountXmlEditor } from '../editor/xmlEditor';
import { buildCodeMirrorPhrases } from '../editor/xmlEditorCore';
import { updateTab } from '../tabsModel';
import { transitionDocumentEditState } from '../validationView';
import { CATALOGS } from './catalogs';
import { policyForText } from './constants';
import type { AppContext } from './context';

export function bindEditor(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const { cmHost } = ctx.dom;
  const { workerClient, analysisWorkerClient, statsWorkerClient, treemapWorkerClient } =
    ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  state.editor = mountXmlEditor({
    host: cmHost,
    initialText: '',
    ariaLabel: t('pane.editorHeading'),
    placeholderText: t('preview.placeholder'),
    initialPhrases: buildCodeMirrorPhrases(CATALOGS[state.locale], CATALOGS.en),
    onUpdate(classification) {
      const activeId = state.tabsManager.activeTabId;
      const currentState = state.editor?.getState();
      if (!currentState) {
        return;
      }

      if (classification.docChanged) {
        const currentText = currentState.doc.toString();
        const beforeModified = actions.getCurrentTab().documentEditState.isModifiedSinceLoad;

        actions.clearOutlineDebounce();
        actions.clearStatsDebounce();
        actions.clearTreemapDebounce();
        analysisWorkerClient.cancel();
        statsWorkerClient.cancel();
        treemapWorkerClient.cancel();
        outlineStore.invalidateTab(activeId);
        statsStore.invalidateTab(activeId);
        treemapStore.invalidateTab(activeId);
        state.staleStatsTabIds.add(activeId);
        state.staleTreemapTabIds.add(activeId);

        state.tabsManager = updateTab(state.tabsManager, activeId, (tab) => ({
          ...tab,
          editorState: currentState,
          ...(classification.userEdited
            ? {
                isProcessing: false,
                documentEditState: transitionDocumentEditState(tab.documentEditState, {
                  type: 'user-edited',
                }),
              }
            : {}),
        }));

        const afterModified = actions.getCurrentTab().documentEditState.isModifiedSinceLoad;
        if (beforeModified !== afterModified) {
          actions.renderTabBar();
        }

        if (classification.userEdited) {
          actions.clearXsdResultForTab(activeId);
          actions.clearDtdResultForTab(activeId);
          actions.clearSchematronResultForTab(activeId);
          actions.clearDebounce();
          workerClient.cancel();
          const scheduledTabId = activeId;
          const scheduledText = currentText;
          const debounceMs = policyForText(currentText).inputDebounceMs;
          state.debounceTimer = setTimeout(() => {
            state.debounceTimer = null;
            if (scheduledTabId !== state.tabsManager.activeTabId) {
              state.pendingRecheckTabIds.add(scheduledTabId);
              return;
            }
            void actions.runWorkerCheckForTab(scheduledTabId, scheduledText);
          }, debounceMs);
        }
        actions.scheduleXPathLookupForTab(activeId);
      } else if (classification.selectionSet) {
        state.tabsManager = updateTab(state.tabsManager, activeId, (tab) => ({
          ...tab,
          editorState: currentState,
        }));
        if (!state.editor?.isComposing()) {
          outlineStore.syncFromCaretOffset(activeId, currentState.selection.main.head);
          treemapStore.syncFromCaretOffset(activeId, currentState.selection.main.head);
        }
        actions.scheduleXPathLookupForTab(activeId);
      }
    },
    onCompositionEnd() {
      const activeId = state.tabsManager.activeTabId;
      actions.scheduleXPathLookupForTab(activeId);
      const activeTab = actions.getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        state.pendingOutlineTabIds.delete(activeId)
      ) {
        actions.scheduleOutlineBuildForTab(activeId, state.editor?.getText() ?? '', 0);
      } else {
        outlineStore.syncFromCaretOffset(activeId, state.editor?.headOffset() ?? 0);
      }
      if (
        outlineStore.activeSideTab.value === 'stats' &&
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        state.pendingStatsTabIds.delete(activeId)
      ) {
        actions.scheduleStatsBuildForTab(activeId, state.editor?.getText() ?? '', 0);
      }
      if (
        outlineStore.activeSideTab.value === 'treemap' &&
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        state.pendingTreemapTabIds.delete(activeId)
      ) {
        actions.scheduleTreemapBuildForTab(activeId, state.editor?.getText() ?? '', 0);
      } else {
        treemapStore.syncFromCaretOffset(activeId, state.editor?.headOffset() ?? 0);
      }
    },
    onFileDrop(droppedFile) {
      if (droppedFile) {
        void actions.openXmlFile(droppedFile);
      }
    },
  });

  actions.saveActiveEditorSnapshot();
}
