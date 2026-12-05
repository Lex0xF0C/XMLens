import { updateTab } from '../tabsModel';
import { transitionDocumentEditState } from '../validationView';
import type { AppContext } from './context';

/** Opens generated text in a new, unsaved tab named `fileName` and checks it for well-formedness. */
export function openGeneratedTab(ctx: AppContext, text: string, fileName: string): void {
  const { state, actions } = ctx;
  actions.createAndActivateBlankTab();
  const tabId = state.tabsManager.activeTabId;
  const fresh = state.editor?.createEmptyState(text) ?? null;
  state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
    ...tab,
    filename: fileName,
    editorState: fresh,
    // Unsaved generated content: closing the tab must ask first.
    documentEditState: transitionDocumentEditState(tab.documentEditState, { type: 'user-edited' }),
  }));
  if (fresh !== null) {
    state.editor?.setState(fresh);
  }
  actions.renderTabBar();
  actions.updateStatusViews();
  void actions.runWorkerCheckForTab(tabId, text, { assumedEncoding: 'UTF-8' });
}
