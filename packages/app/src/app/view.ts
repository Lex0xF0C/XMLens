/** Rendering of status bar, diagnostics list, tab bar, and locale-dependent text. */
import { formatCodeUnitHex, formatMessage, type Diagnostic } from '@xmlens/core';
import { type XmlEditorState } from '../editor/xmlEditor';
import { buildCodeMirrorPhrases } from '../editor/xmlEditorCore';
import { BASIC_XML_SNIPPETS } from '../snippets';
import {
  formatTabDisplayLabel,
  getActiveTab,
  getTabBaseName,
  type DocumentTabState,
  updateTab,
} from '../tabsModel';
import {
  buildValidationViewModel,
  resolveEffectiveXPathStatus,
  resolveStatusBarState,
} from '../validationView';
import { selectRepairDiagnostics } from '../repair/repairReport';
import { CATALOGS } from './catalogs';
import { APP_VERSION } from './constants';
import { combineValidationExtras } from '../dtd/dtdSummary';
import { createEl } from './dom';
import type { AppActions, AppContext } from './context';

export function createView(
  ctx: AppContext,
): Pick<
  AppActions,
  | 'applyDocumentAttributes'
  | 'getCurrentTab'
  | 'saveActiveEditorSnapshot'
  | 'updateXPathStatusView'
  | 'clearXPathStatusForTab'
  | 'updateStatusViews'
  | 'setTabCheckingState'
  | 'renderTabBar'
  | 'updateCloseTabDialogLocaleText'
  | 'updateSaveDynamicLocaleText'
  | 'updateSaveDeclarationLocaleText'
  | 'applyLocale'
> {
  const { state, t, severityLabel, actions } = ctx;
  const {
    skipLink,
    appTitle,
    toolbar,
    openBtn,
    saveBtn,
    sampleBtn,
    formatBtn,
    searchBtn,
    checkBtn,
    snippetLabel,
    snippetOptionElements,
    insertSnippetBtn,
    aboutBtn,
    settingsGroup,
    langLabel,
    themeLabel,
    themeOptionElements,
    encodingLabel,
    encodingAutoOption,
    indentLabel,
    indentOptionElements,
    editorHeading,
    tabList,
    closeTabBtn,
    newTabBtn,
    editorTabPanel,
    diagHeading,
    sideTabList,
    diagSideTabBtn,
    outlineSideTabBtn,
    statsSideTabBtn,
    treemapSideTabBtn,
    resultBox,
    repairBar,
    copyRepairBtn,
    saveRepairBtn,
    repairStatus,
    diagListContainer,
    statusBar,
    statusStateField,
    statusCountField,
    statusEncodingField,
    statusXpathField,
    statusLangField,
    statusPrivacyField,
    aboutTitle,
    aboutVersionP,
    aboutLicenseP,
    aboutPrivacyP,
    aboutNoticesTextNode,
    aboutNoticesLink,
    aboutCloseBtn,
    saveTitle,
    saveLegacyNotice,
    saveFilenameLabel,
    saveEncodingLabel,
    saveBomLabel,
    saveBomHint,
    saveEolLabel,
    saveEolLfOption,
    saveEolCrLfOption,
    saveDeclLabel,
    saveDeclDetail,
    saveErrorBox,
    saveCancelBtn,
    saveConfirmBtn,
    closeTabDialogTitle,
    closeTabDialogMessage,
    closeTabKeepBtn,
    closeTabDiscardBtn,
  } = ctx.dom;
  const { xpathWorkerClient } = ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  const applyDocumentAttributes = (): void => {
    document.documentElement.lang = state.locale;
    document.documentElement.dataset.theme = state.theme;
    document.title = `${t('app.name')} — ${t('app.tagline')}`;
  };

  const getCurrentTab = (): DocumentTabState<XmlEditorState> => getActiveTab(state.tabsManager);

  const saveActiveEditorSnapshot = (): void => {
    const currentState = state.editor?.getState();
    if (!currentState) {
      return;
    }
    const activeId = state.tabsManager.activeTabId;
    state.tabsManager = updateTab(state.tabsManager, activeId, (tab) => ({
      ...tab,
      editorState: currentState,
    }));
  };

  const updateXPathStatusView = (): void => {
    const activeTab = getCurrentTab();
    const effectiveStatus = resolveEffectiveXPathStatus(
      activeTab.validationStatus,
      activeTab.xpathStatus,
    );
    if (effectiveStatus.kind === 'path') {
      statusXpathField.textContent = t('statusBar.xpath', {
        value: effectiveStatus.breadcrumb,
      });
      statusXpathField.title = effectiveStatus.breadcrumb;
    } else {
      statusXpathField.textContent = t('statusBar.xpath', {
        value: t('statusBar.xpathNone'),
      });
      statusXpathField.removeAttribute('title');
    }
  };

  const clearXPathStatusForTab = (tabId: string): void => {
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      xpathEpoch: tab.xpathEpoch + 1,
      xpathStatus: { kind: 'none' },
    }));
    if (tabId === state.tabsManager.activeTabId) {
      actions.clearXPathDebounce();
      xpathWorkerClient.cancel();
      updateXPathStatusView();
    }
  };

  const renderDiagnosticsList = (
    diagnostics: readonly Diagnostic[],
    truncatedDiagnostics: boolean,
  ): void => {
    diagListContainer.replaceChildren();
    if (diagnostics.length === 0) {
      return;
    }

    const list = createEl('ul', {
      className: 'diag-list',
      attrs: { 'aria-label': t('diagnostics.listLabel') },
    });

    for (const diag of diagnostics) {
      const item = createEl('li', { className: `diag-item is-${diag.severity}` });
      const jumpBtn = createEl('button', {
        className: 'diag-item-btn',
        attrs: { type: 'button' },
      });

      jumpBtn.appendChild(
        createEl('span', {
          className: `diag-severity is-${diag.severity}`,
          text: severityLabel(diag.severity),
        }),
      );

      if (diag.range) {
        jumpBtn.appendChild(
          createEl('span', {
            className: 'diag-loc',
            text: t('diagnostics.location', {
              line: diag.range.line,
              column: diag.range.column,
            }),
          }),
        );
      }

      const localizedMsg = formatMessage(
        CATALOGS[state.locale],
        CATALOGS.en,
        diag.messageKey,
        diag.params,
      );
      jumpBtn.appendChild(createEl('span', { className: 'diag-text', text: localizedMsg }));

      jumpBtn.addEventListener('click', () => {
        state.editor?.setSelection(diag.range?.offset ?? 0, {
          focus: true,
          scrollIntoView: true,
        });
        actions.scheduleXPathLookupForTab(state.tabsManager.activeTabId, 0);
      });

      item.appendChild(jumpBtn);

      const rawDetail = diag.params?.detail;
      if (typeof rawDetail === 'string' && rawDetail.length > 0) {
        const details = createEl('details', { className: 'diag-raw-details' });
        details.append(
          createEl('summary', {
            className: 'diag-raw-summary',
            text: t('diagnostics.rawDetail'),
          }),
          createEl('code', { className: 'diag-raw-code', text: rawDetail }),
        );
        item.appendChild(details);
      }

      list.appendChild(item);
    }

    diagListContainer.appendChild(list);

    if (truncatedDiagnostics) {
      diagListContainer.appendChild(
        createEl('p', {
          className: 'diag-truncated',
          text: t('diagnostics.truncated', { shown: diagnostics.length }),
        }),
      );
    }
  };

  const formatDiagnosticMessage = (diag: Diagnostic): string =>
    formatMessage(CATALOGS[state.locale], CATALOGS.en, diag.messageKey, diag.params);

  const updateStatusViews = (): void => {
    const activeTab = getCurrentTab();
    resultBox.classList.remove('is-valid', 'is-invalid', 'has-warnings');
    diagListContainer.replaceChildren();

    const encodingValue =
      activeTab.loadedEncodingInfo === null
        ? t('statusBar.encodingNone')
        : activeTab.loadedEncodingInfo.hasBom
          ? t('statusBar.encodingWithBom', { encoding: activeTab.loadedEncodingInfo.encoding })
          : activeTab.loadedEncodingInfo.encoding;
    statusEncodingField.textContent = t('statusBar.encoding', { value: encodingValue });

    // Huge-tier tabs have no text to save, format, check, or validate (`ADR-0017`).
    const isHugeTab = activeTab.hugeFileBytes !== null;
    for (const btn of [
      saveBtn,
      formatBtn,
      checkBtn,
      insertSnippetBtn,
      ctx.dom.xsd.openBtn,
      ctx.dom.dtd.openBtn,
      ctx.dom.schematron.openBtn,
      ctx.dom.xslt.openBtn,
      ctx.dom.diagram.openBtn,
      ctx.dom.explorer.openBtn,
      ctx.dom.schemaRef.openBtn,
      ctx.dom.braceglassBtn,
    ]) {
      btn.disabled = isHugeTab;
    }

    const viewModel = buildValidationViewModel(activeTab.validationStatus);
    for (const cls of viewModel.resultClasses) {
      resultBox.classList.add(cls);
    }
    const resultParams =
      viewModel.resultDetailKey !== undefined
        ? { ...viewModel.resultMessageParams, detail: t(viewModel.resultDetailKey) }
        : viewModel.resultMessageParams;
    resultBox.textContent = t(viewModel.resultMessageKey, resultParams);
    const statusStateDisplay = resolveStatusBarState(activeTab.isProcessing, viewModel);
    statusStateField.textContent = t(statusStateDisplay.key, statusStateDisplay.params);
    statusCountField.textContent = t('statusBar.elements', { count: viewModel.elementCount });
    const xsdResult = state.xsdResults.get(activeTab.id);
    const dtdResult = state.dtdResults.get(activeTab.id);
    const schematronResult = state.schematronResults.get(activeTab.id);
    const extras = combineValidationExtras(
      viewModel.diagnostics,
      xsdResult,
      dtdResult,
      schematronResult,
    );
    for (const key of extras.extraSummaryKeys) {
      resultBox.textContent += ` / ${t(key)}`;
    }
    if (extras.extraSummaryKeys.length > 0) {
      const nextValid = !resultBox.classList.contains('is-invalid') && extras.allValid;
      resultBox.classList.remove('is-valid');
      resultBox.classList.add(nextValid ? 'is-valid' : 'is-invalid');
    }
    const hasRepairItems = selectRepairDiagnostics(extras.diagnostics).length > 0;
    repairBar.hidden = !hasRepairItems;
    if (!hasRepairItems) {
      repairStatus.textContent = '';
    }
    renderDiagnosticsList(extras.diagnostics, viewModel.truncatedDiagnostics);
    state.editor?.setDiagnostics(extras.diagnostics, formatDiagnosticMessage);
    updateXPathStatusView();
  };

  const setTabCheckingState = (tabId: string): void => {
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      isProcessing: true,
    }));
    if (tabId === state.tabsManager.activeTabId) {
      statusStateField.textContent = t('statusBar.checking');
    }
  };

  const renderTabBar = (): void => {
    const activeTab = getCurrentTab();
    const tabButtons: HTMLButtonElement[] = [];

    for (const tab of state.tabsManager.tabs) {
      const isSelected = tab.id === activeTab.id;
      const btnId = `tab-btn-${tab.id}`;
      const btn = createEl('button', {
        className: isSelected ? 'tab-btn is-active' : 'tab-btn',
        text: formatTabDisplayLabel(tab),
        attrs: {
          id: btnId,
          type: 'button',
          role: 'tab',
          'aria-selected': isSelected ? 'true' : 'false',
          tabindex: isSelected ? '0' : '-1',
          'aria-controls': 'editor-tabpanel',
          title: tab.filename !== null ? `${tab.filename} (${tab.uri})` : tab.uri,
          'data-tab-id': tab.id,
          'data-tab-uri': tab.uri,
        },
      });
      btn.addEventListener('click', () => {
        actions.switchToTab(tab.id);
      });
      btn.addEventListener('auxclick', (event) => {
        if (event.button === 1) {
          event.preventDefault();
          actions.requestCloseTab(tab.id, btn);
        }
      });
      tabButtons.push(btn);
    }

    tabList.replaceChildren(...tabButtons);
    editorTabPanel.setAttribute('aria-labelledby', `tab-btn-${activeTab.id}`);
    closeTabBtn.setAttribute('aria-label', `${t('tabs.closeTab')}: ${getTabBaseName(activeTab)}`);
  };

  const updateSaveDeclarationLocaleText = (): void => {
    if (state.activeSaveDeclCheck === null || !state.activeSaveDeclCheck.needsUpdate) {
      return;
    }
    saveDeclLabel.textContent = t('save.updateDecl', {
      encoding: state.activeSaveSelectedEncoding,
    });
    saveDeclDetail.textContent =
      state.activeSaveDeclCheck.declaredEncoding !== undefined
        ? t('save.updateDeclDetail', { declared: state.activeSaveDeclCheck.declaredEncoding })
        : t('save.addDeclEncodingDetail');
  };

  const updateSaveDynamicLocaleText = (): void => {
    if (state.activeSaveLegacyEncoding !== undefined) {
      saveLegacyNotice.textContent = t('save.legacyNotice', {
        encoding: state.activeSaveLegacyEncoding,
      });
    }
    updateSaveDeclarationLocaleText();
    if (state.activeSaveLoneSurrogate !== null) {
      saveErrorBox.textContent = t('save.loneSurrogateError', {
        codeUnit: formatCodeUnitHex(state.activeSaveLoneSurrogate.codeUnit),
        line: state.activeSaveLoneSurrogate.line,
        column: state.activeSaveLoneSurrogate.column,
        offset: state.activeSaveLoneSurrogate.offset,
      });
    }
  };

  const updateCloseTabDialogLocaleText = (): void => {
    closeTabDialogTitle.textContent = t('tabs.confirmCloseTitle');
    closeTabDialogMessage.textContent = t('tabs.confirmCloseMessage', {
      name: state.pendingCloseTabName,
    });
    closeTabKeepBtn.textContent = t('tabs.confirmCloseKeep');
    closeTabDiscardBtn.textContent = t('tabs.confirmCloseDiscard');
  };

  const applyLocale = (): void => {
    applyDocumentAttributes();

    skipLink.textContent = t('app.skipToMain');
    appTitle.textContent = t('app.name');

    toolbar.setAttribute('aria-label', t('toolbar.label'));
    openBtn.textContent = t('toolbar.openFile');
    saveBtn.textContent = t('toolbar.saveAs');
    sampleBtn.textContent = t('toolbar.loadSample');
    formatBtn.textContent = t('toolbar.format');
    searchBtn.textContent = t('toolbar.search');
    checkBtn.textContent = t('toolbar.checkWellFormedness');
    aboutBtn.textContent = t('toolbar.about');
    repairBar.setAttribute('aria-label', t('repair.groupLabel'));
    copyRepairBtn.textContent = t('repair.copy');
    saveRepairBtn.textContent = t('repair.save');
    repairStatus.textContent = '';

    snippetLabel.textContent = t('snippets.label');
    for (const snippet of BASIC_XML_SNIPPETS) {
      const opt = snippetOptionElements.get(snippet.id);
      if (opt) {
        opt.textContent = t(snippet.labelKey);
      }
    }
    insertSnippetBtn.textContent = t('snippets.insert');

    settingsGroup.setAttribute('aria-label', t('nav.settingsLabel'));
    encodingLabel.textContent = t('nav.fileEncoding');
    if (encodingAutoOption !== null) {
      encodingAutoOption.textContent = t('encoding.auto');
    }
    indentLabel.textContent = t('nav.indentStyle');
    const spaces2Option = indentOptionElements.get('spaces-2');
    if (spaces2Option) {
      spaces2Option.textContent = t('indent.spaces2');
    }
    const spaces4Option = indentOptionElements.get('spaces-4');
    if (spaces4Option) {
      spaces4Option.textContent = t('indent.spaces4');
    }
    const tabOption = indentOptionElements.get('tab');
    if (tabOption) {
      tabOption.textContent = t('indent.tab');
    }

    langLabel.textContent = t('nav.language');
    themeLabel.textContent = t('nav.theme');
    const lightOption = themeOptionElements.get('light');
    if (lightOption) {
      lightOption.textContent = t('theme.light');
    }
    const darkOption = themeOptionElements.get('dark');
    if (darkOption) {
      darkOption.textContent = t('theme.dark');
    }
    const highContrastOption = themeOptionElements.get('high-contrast');
    if (highContrastOption) {
      highContrastOption.textContent = t('theme.highContrast');
    }

    editorHeading.textContent = t('pane.editorHeading');
    tabList.setAttribute('aria-label', t('tabs.listLabel'));
    closeTabBtn.textContent = t('tabs.closeTab');
    newTabBtn.textContent = t('tabs.newTab');
    renderTabBar();

    state.editor?.setAriaLabel(t('pane.editorHeading'));
    state.editor?.setPlaceholder(t('preview.placeholder'));
    state.editor?.setPhrases(buildCodeMirrorPhrases(CATALOGS[state.locale], CATALOGS.en));
    diagHeading.textContent = t('pane.diagnosticsHeading');
    sideTabList.setAttribute('aria-label', t('sideTabs.label'));
    diagSideTabBtn.textContent = t('sideTabs.diagnostics');
    outlineSideTabBtn.textContent = t('sideTabs.outline');
    statsSideTabBtn.textContent = t('sideTabs.stats');
    treemapSideTabBtn.textContent = t('sideTabs.treemap');
    outlineStore.setLocale(state.locale);
    statsStore.setLocale(state.locale);
    treemapStore.setLocale(state.locale);
    actions.applyExplorerLocale();
    actions.applyXPathLocale();

    statusBar.setAttribute('aria-label', t('statusBar.label'));
    statusLangField.textContent = t('statusBar.language');
    statusPrivacyField.textContent = t('statusBar.localOnly');

    aboutTitle.textContent = t('about.title');
    aboutVersionP.textContent = t('about.version', { version: APP_VERSION });
    aboutLicenseP.textContent = t('about.license');
    aboutPrivacyP.textContent = t('about.privacy');
    aboutNoticesTextNode.data = t('about.noticesLabel');
    aboutNoticesLink.textContent = t('about.noticesLink');
    aboutCloseBtn.textContent = t('about.close');

    saveTitle.textContent = t('save.title');
    saveFilenameLabel.textContent = t('save.filename');
    saveEncodingLabel.textContent = t('save.encoding');
    saveBomLabel.textContent = t('save.bomLabel');
    saveBomHint.textContent = t('save.bomRequiredHint');
    saveEolLabel.textContent = t('save.lineEnding');
    saveEolLfOption.textContent = t('save.lineEndingLf');
    saveEolCrLfOption.textContent = t('save.lineEndingCrLf');
    saveCancelBtn.textContent = t('save.cancel');
    saveConfirmBtn.textContent = t('save.confirm');
    updateSaveDynamicLocaleText();
    updateCloseTabDialogLocaleText();
    actions.applyXsdLocale();
    actions.applyDtdLocale();
    actions.applySchematronLocale();
    actions.applyXsltLocale();
    actions.applyDiffLocale();
    actions.applyDiagramLocale();
    actions.applySchemaExplorerLocale();
    actions.applySchemaRefLocale();
    actions.applyProjectSearchLocale();
    actions.applySaveProjectLocale();
    actions.applyBraceglassLocale();

    updateStatusViews();
  };
  return {
    applyDocumentAttributes,
    getCurrentTab,
    saveActiveEditorSnapshot,
    updateXPathStatusView,
    clearXPathStatusForTab,
    updateStatusViews,
    setTabCheckingState,
    renderTabBar,
    updateCloseTabDialogLocaleText,
    updateSaveDynamicLocaleText,
    updateSaveDeclarationLocaleText,
    applyLocale,
  };
}
