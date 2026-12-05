/** Toolbar and settings controls: snippets, open, language/theme/encoding/indent, sample, search, check. */
import { findSnippetById } from '../snippets';
import { updateTab } from '../tabsModel';
import { transitionDocumentEditState } from '../validationView';
import { STORAGE_LANG_KEY, STORAGE_THEME_KEY } from './constants';
import { isEncodingOverride, isIndentStyle } from './prefs';
import type { AppContext } from './context';

export function bindToolbar(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const {
    fileInput,
    openBtn,
    sampleBtn,
    searchBtn,
    checkBtn,
    snippetSelect,
    insertSnippetBtn,
    langSelect,
    themeSelect,
    encodingSelect,
    indentSelect,
  } = ctx.dom;
  const { analysisWorkerClient, statsWorkerClient, treemapWorkerClient } = ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  insertSnippetBtn.addEventListener('click', () => {
    if (state.editor?.isComposing()) {
      return;
    }
    const snippet = findSnippetById(snippetSelect.value);
    if (snippet) {
      state.editor?.insertSnippetUndoable(snippet);
    }
  });

  openBtn.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });

  langSelect.addEventListener('change', () => {
    const next = langSelect.value === 'ja' ? 'ja' : 'en';
    state.locale = next;
    try {
      window.localStorage.setItem(STORAGE_LANG_KEY, next);
    } catch {
      // Ignore storage access restrictions.
    }
    actions.applyLocale();
  });

  themeSelect.addEventListener('change', () => {
    const val = themeSelect.value;
    if (val === 'light' || val === 'dark' || val === 'high-contrast') {
      state.theme = val;
      try {
        window.localStorage.setItem(STORAGE_THEME_KEY, val);
      } catch {
        // Ignore storage access restrictions.
      }
      actions.applyDocumentAttributes();
    }
  });

  encodingSelect.addEventListener('change', () => {
    if (isEncodingOverride(encodingSelect.value)) {
      state.encodingOverride = encodingSelect.value;
      const activeTab = actions.getCurrentTab();
      if (activeTab.loadedFileBytes !== null && !activeTab.documentEditState.isModifiedSinceLoad) {
        void actions.decodeAndCheckLoadedBytesForTab(activeTab.id, activeTab.loadedFileBytes);
      }
    }
  });

  indentSelect.addEventListener('change', () => {
    if (isIndentStyle(indentSelect.value)) {
      state.indentStyle = indentSelect.value;
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) {
      return;
    }
    await actions.openXmlFile(file);
  });

  sampleBtn.addEventListener('click', () => {
    if (state.editor?.isComposing()) {
      return;
    }
    actions.clearDebounce();
    actions.clearOutlineDebounce();
    actions.clearStatsDebounce();
    actions.clearTreemapDebounce();
    analysisWorkerClient.cancel();
    statsWorkerClient.cancel();
    treemapWorkerClient.cancel();
    state.pendingStatsTabIds.delete(state.tabsManager.activeTabId);
    state.pendingTreemapTabIds.delete(state.tabsManager.activeTabId);
    const activeId = state.tabsManager.activeTabId;
    actions.clearXsdResultForTab(activeId);
    actions.clearDtdResultForTab(activeId);
    actions.clearSchematronResultForTab(activeId);
    state.staleStatsTabIds.add(activeId);
    state.staleTreemapTabIds.add(activeId);
    const sampleXml = t('preview.sampleXml');
    const freshState = state.editor?.createEmptyState(sampleXml) ?? null;

    state.tabsManager = updateTab(state.tabsManager, activeId, (tab) => ({
      ...tab,
      filename: null,
      editorState: freshState,
      loadedFileBytes: null,
      hugeFileBytes: null,
      loadedLineEnding: 'LF',
      loadedEncodingInfo: null,
      documentEditState: transitionDocumentEditState(tab.documentEditState, {
        type: 'sample-loaded',
      }),
    }));
    outlineStore.applyValidationStatus(activeId, { kind: 'empty' }, { resetExpanded: true });
    statsStore.applyValidationStatus(activeId, { kind: 'empty' });
    treemapStore.applyValidationStatus(activeId, { kind: 'empty' });
    if (freshState) {
      state.editor?.setState(freshState);
    }
    actions.clearXPathStatusForTab(activeId);
    actions.renderTabBar();
    void actions.runWorkerCheckForTab(activeId, sampleXml, { assumedEncoding: 'UTF-8' });
  });

  searchBtn.addEventListener('click', () => {
    state.editor?.openSearchPanel();
  });

  checkBtn.addEventListener('click', () => {
    actions.clearDebounce();
    actions.saveActiveEditorSnapshot();
    const activeTab = actions.getCurrentTab();
    const currentText = state.editor?.getText() ?? '';
    if (activeTab.loadedFileBytes !== null && !activeTab.documentEditState.isModifiedSinceLoad) {
      void actions.runWorkerCheckForTab(activeTab.id, currentText, {
        ...(activeTab.documentEditState.lastAssumedEncoding !== undefined
          ? { assumedEncoding: activeTab.documentEditState.lastAssumedEncoding }
          : {}),
        preDiagnostics: activeTab.documentEditState.lastPreDiagnostics,
      });
    } else {
      void actions.runWorkerCheckForTab(activeTab.id, currentText);
    }
  });
}
