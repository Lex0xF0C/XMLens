import { type IndentStyle } from '@xmlens/core';
import { ENCODING_OVERRIDE_OPTIONS } from '../decodeXml';
import { SAVE_ENCODING_OPTIONS } from '../saveXml';
import { BASIC_XML_SNIPPETS, type BasicSnippetId } from '../snippets';
import { createEl } from './dom';
import { buildSaveProjectDom } from './saveProjectDom';
import { buildXPathDom } from './xpathPanelDom';
import { buildDtdDom } from './dtdDialogDom';
import { buildSchematronDom } from './schematronDialogDom';
import { buildXsltDom } from './xsltDialogDom';
import { buildDiffDom } from './diffDialogDom';
import { buildDiagramDom } from './diagramDialogDom';
import { buildExplorerDom } from './explorerDialogDom';
import { buildSchemaRefDom } from './schemaRefDom';
import { buildProjectSearchDom } from './projectSearchDom';
import { buildXsdDom } from './xsdDialogDom';
import type { EncodingOverride } from '../decodeXml';
import type { ThemeMode } from './prefs';
import type { LocaleCode } from '@xmlens/core';

export interface WorkbenchInitialValues {
  readonly locale: LocaleCode;
  readonly theme: ThemeMode;
  readonly encodingOverride: EncodingOverride;
  readonly indentStyle: IndentStyle;
}

/**
 * Builds the workbench DOM once; locale switches later update text in place so editor state,
 * Undo history, focus, and open dialogs survive.
 */
export function buildWorkbenchDom(init: WorkbenchInitialValues) {
  const workbench = createEl('div', { className: 'workbench' });

  const skipLink = createEl('a', {
    className: 'skip-link',
    attrs: { href: '#main-content' },
  });
  workbench.appendChild(skipLink);

  const titleBar = createEl('header', { className: 'title-bar' });
  const appTitle = createEl('h1', { className: 'app-title' });
  titleBar.appendChild(appTitle);
  workbench.appendChild(titleBar);

  const toolbar = createEl('div', {
    className: 'toolbar',
    attrs: { role: 'toolbar' },
  });

  const actionsGroup = createEl('div', { className: 'toolbar-actions' });
  const fileInput = createEl('input', {
    className: 'hidden-file-input',
    attrs: {
      type: 'file',
      accept: '.xml,.xsd,.xsl,.xslt,.sch,.rng,.svg,application/xml,text/xml',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });

  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { type: 'button' },
  });
  const saveBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'save-button', type: 'button' },
  });
  const sampleBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { type: 'button' },
  });
  const formatBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'format-button', type: 'button' },
  });
  const searchBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'search-button', type: 'button' },
  });
  const checkBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { type: 'button' },
  });

  const xsd = buildXsdDom();
  const dtd = buildDtdDom();
  const schematron = buildSchematronDom();
  const xslt = buildXsltDom();
  const diff = buildDiffDom();
  const diagram = buildDiagramDom();
  const explorer = buildExplorerDom();
  const schemaRef = buildSchemaRefDom();
  const projectSearch = buildProjectSearchDom();
  const saveProject = buildSaveProjectDom();

  const snippetGroup = createEl('div', { className: 'control-group snippet-group' });
  const snippetLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'snippet-select' },
  });
  const snippetSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'snippet-select' },
  });
  const snippetOptionElements = new Map<BasicSnippetId, HTMLOptionElement>();
  for (const snippet of BASIC_XML_SNIPPETS) {
    const opt = createEl('option', { attrs: { value: snippet.id } });
    snippetOptionElements.set(snippet.id, opt);
    snippetSelect.appendChild(opt);
  }
  const insertSnippetBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'insert-snippet-button', type: 'button' },
  });
  snippetGroup.append(snippetLabel, snippetSelect, insertSnippetBtn);

  const projectBtn = createEl('button', {
    className: 'tb-btn',
    attrs: {
      id: 'project-button',
      type: 'button',
      'aria-expanded': 'false',
      'aria-controls': 'explorer-pane',
    },
  });

  const aboutBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'about-button', type: 'button' },
  });
  // Hands the document to Braceglass on the same site (ADR-0027); the result shows in the status bar.
  const braceglassBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'braceglass-button', type: 'button', 'aria-describedby': 'status-handoff' },
  });

  actionsGroup.append(
    fileInput,
    openBtn,
    saveBtn,
    sampleBtn,
    formatBtn,
    searchBtn,
    checkBtn,
    projectBtn,
    createEl('span', { className: 'toolbar-sep', attrs: { 'aria-hidden': 'true' } }),
    snippetGroup,
    createEl('span', { className: 'toolbar-sep', attrs: { 'aria-hidden': 'true' } }),
    aboutBtn,
  );
  checkBtn.after(
    xsd.openBtn,
    dtd.openBtn,
    schematron.openBtn,
    xslt.openBtn,
    diff.openBtn,
    diagram.openBtn,
    explorer.openBtn,
    schemaRef.openBtn,
    projectSearch.openBtn,
    braceglassBtn,
  );

  const settingsGroup = createEl('div', {
    className: 'toolbar-settings',
    attrs: { role: 'group' },
  });

  const langGroup = createEl('div', { className: 'control-group' });
  const langLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'locale-select' },
  });
  const langSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'locale-select' },
  });
  for (const code of ['en', 'ja'] as const) {
    const opt = createEl('option', {
      text: code === 'en' ? 'English' : '日本語',
      attrs: { value: code },
    });
    opt.selected = init.locale === code;
    langSelect.appendChild(opt);
  }
  langGroup.append(langLabel, langSelect);

  const themeGroup = createEl('div', { className: 'control-group' });
  const themeLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'theme-select' },
  });
  const themeSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'theme-select' },
  });
  const themeOptionElements = new Map<ThemeMode, HTMLOptionElement>();
  const themeModes: readonly ThemeMode[] = ['light', 'dark', 'high-contrast'];
  for (const mode of themeModes) {
    const opt = createEl('option', { attrs: { value: mode } });
    opt.selected = init.theme === mode;
    themeOptionElements.set(mode, opt);
    themeSelect.appendChild(opt);
  }
  themeGroup.append(themeLabel, themeSelect);

  const encodingGroup = createEl('div', { className: 'control-group' });
  const encodingLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'encoding-select' },
  });
  const encodingSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'encoding-select' },
  });
  let encodingAutoOption: HTMLOptionElement | null = null;
  for (const optionValue of ENCODING_OVERRIDE_OPTIONS) {
    const opt = createEl('option', {
      ...(optionValue === 'auto' ? {} : { text: optionValue }),
      attrs: { value: optionValue },
    });
    opt.selected = init.encodingOverride === optionValue;
    if (optionValue === 'auto') {
      encodingAutoOption = opt;
    }
    encodingSelect.appendChild(opt);
  }
  encodingGroup.append(encodingLabel, encodingSelect);

  const indentGroup = createEl('div', { className: 'control-group' });
  const indentLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'indent-select' },
  });
  const indentSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'indent-select' },
  });
  const indentOptionElements = new Map<IndentStyle, HTMLOptionElement>();
  const indentStyles: readonly IndentStyle[] = ['spaces-2', 'spaces-4', 'tab'];
  for (const styleValue of indentStyles) {
    const opt = createEl('option', { attrs: { value: styleValue } });
    opt.selected = init.indentStyle === styleValue;
    indentOptionElements.set(styleValue, opt);
    indentSelect.appendChild(opt);
  }
  indentGroup.append(indentLabel, indentSelect);

  settingsGroup.append(encodingGroup, indentGroup, langGroup, themeGroup);
  toolbar.append(actionsGroup, settingsGroup);
  workbench.appendChild(toolbar);

  const workspace = createEl('main', {
    className: 'workspace',
    attrs: { id: 'main-content', tabindex: '-1' },
  });

  const editorPane = createEl('section', {
    className: 'pane',
    attrs: { 'aria-labelledby': 'editor-pane-heading' },
  });
  const editorHeading = createEl('h2', {
    className: 'pane-header',
    attrs: { id: 'editor-pane-heading' },
  });
  editorPane.appendChild(editorHeading);

  const tabBar = createEl('div', { className: 'tab-bar' });
  const tabList = createEl('div', {
    className: 'tab-list',
    attrs: { role: 'tablist' },
  });
  const tabBarActions = createEl('div', { className: 'tab-bar-actions' });
  const closeTabBtn = createEl('button', {
    className: 'tb-btn tab-action-btn',
    attrs: { id: 'close-tab-button', type: 'button' },
  });
  const newTabBtn = createEl('button', {
    className: 'tb-btn tab-action-btn',
    attrs: { id: 'new-tab-button', type: 'button' },
  });
  tabBarActions.append(closeTabBtn, newTabBtn);
  tabBar.append(tabList, tabBarActions);
  editorPane.appendChild(tabBar);

  const editorTabPanel = createEl('div', {
    className: 'editor-tabpanel',
    attrs: { id: 'editor-tabpanel', role: 'tabpanel' },
  });
  const cmHost = createEl('div', {
    className: 'cm-host',
    attrs: { id: 'cm-host' },
  });
  editorTabPanel.appendChild(cmHost);
  editorPane.appendChild(editorTabPanel);

  const diagnosticsPane = createEl('section', {
    className: 'pane',
    attrs: { 'aria-labelledby': 'diagnostics-pane-heading' },
  });
  const diagHeading = createEl('h2', {
    className: 'pane-header',
    attrs: { id: 'diagnostics-pane-heading' },
  });
  diagnosticsPane.appendChild(diagHeading);

  const sideTabBar = createEl('div', { className: 'tab-bar side-tab-bar' });
  const sideTabList = createEl('div', {
    className: 'tab-list',
    attrs: { id: 'side-tablist', role: 'tablist' },
  });
  const diagSideTabBtn = createEl('button', {
    className: 'tab-btn is-active',
    attrs: {
      id: 'side-tab-diagnostics',
      type: 'button',
      role: 'tab',
      'aria-selected': 'true',
      tabindex: '0',
      'aria-controls': 'diagnostics-tabpanel',
    },
  });
  const outlineSideTabBtn = createEl('button', {
    className: 'tab-btn',
    attrs: {
      id: 'side-tab-outline',
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      tabindex: '-1',
      'aria-controls': 'outline-tabpanel',
    },
  });
  const statsSideTabBtn = createEl('button', {
    className: 'tab-btn',
    attrs: {
      id: 'side-tab-stats',
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      tabindex: '-1',
      'aria-controls': 'stats-tabpanel',
    },
  });
  const treemapSideTabBtn = createEl('button', {
    className: 'tab-btn',
    attrs: {
      id: 'side-tab-treemap',
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      tabindex: '-1',
      'aria-controls': 'treemap-tabpanel',
    },
  });
  const xpath = buildXPathDom();
  sideTabList.append(
    diagSideTabBtn,
    outlineSideTabBtn,
    statsSideTabBtn,
    treemapSideTabBtn,
    xpath.tabBtn,
  );
  sideTabBar.appendChild(sideTabList);
  diagnosticsPane.appendChild(sideTabBar);

  const diagnosticsBody = createEl('div', {
    className: 'diagnostics-body',
    attrs: {
      id: 'diagnostics-tabpanel',
      role: 'tabpanel',
      'aria-labelledby': 'side-tab-diagnostics',
    },
  });
  const resultBox = createEl('div', {
    className: 'diag-message',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const diagListContainer = createEl('div', { className: 'diag-list-container' });
  const repairBar = createEl('div', {
    className: 'repair-bar',
    attrs: { role: 'group' },
  });
  repairBar.hidden = true;
  const copyRepairBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'repair-copy', type: 'button' },
  });
  const saveRepairBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'repair-save', type: 'button' },
  });
  const repairStatus = createEl('span', {
    className: 'repair-status',
    attrs: { id: 'repair-status', role: 'status' },
  });
  repairBar.append(copyRepairBtn, saveRepairBtn, repairStatus);
  diagnosticsBody.append(resultBox, repairBar, diagListContainer);

  const outlineBody = createEl('div', {
    className: 'outline-body',
    attrs: {
      id: 'outline-tabpanel',
      role: 'tabpanel',
      'aria-labelledby': 'side-tab-outline',
    },
  });
  outlineBody.hidden = true;

  const statsBody = createEl('div', {
    className: 'stats-body',
    attrs: {
      id: 'stats-tabpanel',
      role: 'tabpanel',
      'aria-labelledby': 'side-tab-stats',
    },
  });
  statsBody.hidden = true;

  const treemapBody = createEl('div', {
    className: 'treemap-body',
    attrs: {
      id: 'treemap-tabpanel',
      role: 'tabpanel',
      'aria-labelledby': 'side-tab-treemap',
    },
  });
  treemapBody.hidden = true;

  diagnosticsPane.append(diagnosticsBody, outlineBody, statsBody, treemapBody, xpath.body);

  const explorerPane = createEl('section', {
    className: 'pane explorer-pane',
    attrs: { id: 'explorer-pane', 'aria-labelledby': 'explorer-pane-heading' },
  });
  explorerPane.hidden = true;
  const explorerHeading = createEl('h2', {
    className: 'pane-header',
    attrs: { id: 'explorer-pane-heading' },
  });
  const explorerBody = createEl('div', { className: 'explorer-body' });
  explorerPane.append(explorerHeading, explorerBody);

  workspace.append(explorerPane, editorPane, diagnosticsPane);
  workbench.appendChild(workspace);

  const statusBar = createEl('footer', {
    className: 'status-bar',
    attrs: { role: 'contentinfo' },
  });
  const statusFields = createEl('div', { className: 'status-fields' });
  const statusStateField = createEl('span', { className: 'status-field' });
  const statusCountField = createEl('span', { className: 'status-field' });
  const statusEncodingField = createEl('span', { className: 'status-field' });
  const statusXpathField = createEl('span', {
    className: 'status-field status-xpath',
    attrs: { id: 'status-xpath' },
  });
  const statusLangField = createEl('span', { className: 'status-field' });
  const statusHandoffField = createEl('span', {
    className: 'status-field',
    attrs: { id: 'status-handoff', role: 'status', 'aria-live': 'polite' },
  });
  statusHandoffField.hidden = true;
  statusFields.append(
    statusStateField,
    statusCountField,
    statusEncodingField,
    statusXpathField,
    statusLangField,
    statusHandoffField,
  );

  const statusPrivacyField = createEl('span', { className: 'status-field' });
  statusBar.append(statusFields, statusPrivacyField);
  workbench.appendChild(statusBar);

  const aboutDialog = createEl('dialog', {
    className: 'about-dialog',
    attrs: { 'aria-labelledby': 'about-dialog-title' },
  });
  const aboutHeader = createEl('div', { className: 'about-header' });
  const aboutTitle = createEl('h2', {
    className: 'about-title',
    attrs: { id: 'about-dialog-title' },
  });
  aboutHeader.appendChild(aboutTitle);
  const aboutBody = createEl('div', { className: 'about-body' });
  const aboutVersionP = createEl('p');
  const aboutLicenseP = createEl('p');
  const aboutPrivacyP = createEl('p');
  const aboutNoticesTextNode = document.createTextNode('');
  const aboutNoticesLink = createEl('a', {
    className: 'about-link',
    attrs: {
      href: './THIRD_PARTY_NOTICES.md',
      target: '_blank',
      rel: 'noopener noreferrer',
    },
  });
  const noticesParagraph = createEl('p');
  noticesParagraph.append(aboutNoticesTextNode, aboutNoticesLink);
  aboutBody.append(aboutVersionP, aboutLicenseP, aboutPrivacyP, noticesParagraph);
  const aboutFooter = createEl('div', { className: 'about-footer' });
  const aboutCloseBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { type: 'button' },
  });
  aboutFooter.appendChild(aboutCloseBtn);
  aboutDialog.append(aboutHeader, aboutBody, aboutFooter);
  workbench.appendChild(aboutDialog);
  workbench.appendChild(xsd.dialog);
  workbench.appendChild(dtd.dialog);
  workbench.appendChild(schematron.dialog);
  workbench.appendChild(xslt.dialog);
  workbench.appendChild(diff.dialog);
  workbench.appendChild(diagram.dialog);
  workbench.appendChild(explorer.dialog);
  workbench.appendChild(schemaRef.dialog);
  workbench.appendChild(projectSearch.dialog);

  const saveDialog = createEl('dialog', {
    className: 'about-dialog save-dialog',
    attrs: { 'aria-labelledby': 'save-dialog-title' },
  });
  const saveForm = createEl('form');
  const saveHeader = createEl('div', { className: 'about-header' });
  const saveTitle = createEl('h2', {
    className: 'about-title',
    attrs: { id: 'save-dialog-title' },
  });
  saveHeader.appendChild(saveTitle);

  const saveBody = createEl('div', { className: 'save-dialog-body' });

  const saveLegacyNotice = createEl('p', {
    className: 'save-notice',
    attrs: { role: 'note' },
  });
  saveLegacyNotice.hidden = true;

  const saveFilenameField = createEl('div', { className: 'save-field' });
  const saveFilenameLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'save-filename-input' },
  });
  const saveFilenameInput = createEl('input', {
    className: 'save-input',
    attrs: { id: 'save-filename-input', type: 'text', required: 'true' },
  });
  saveFilenameField.append(saveFilenameLabel, saveFilenameInput);

  const saveEncodingField = createEl('div', { className: 'save-field' });
  const saveEncodingLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'save-encoding-select' },
  });
  const saveEncodingSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'save-encoding-select' },
  });
  for (const encOption of SAVE_ENCODING_OPTIONS) {
    saveEncodingSelect.appendChild(
      createEl('option', { text: encOption, attrs: { value: encOption } }),
    );
  }
  saveEncodingField.append(saveEncodingLabel, saveEncodingSelect);

  const saveBomGroup = createEl('div', { className: 'save-field' });
  const saveBomRow = createEl('div', { className: 'save-checkbox-row' });
  const saveBomCheckbox = createEl('input', {
    attrs: { id: 'save-bom-checkbox', type: 'checkbox' },
  });
  const saveBomLabel = createEl('label', {
    attrs: { for: 'save-bom-checkbox' },
  });
  saveBomRow.append(saveBomCheckbox, saveBomLabel);
  const saveBomHint = createEl('p', { className: 'save-hint' });
  saveBomHint.hidden = true;
  saveBomGroup.append(saveBomRow, saveBomHint);

  const saveEolField = createEl('div', { className: 'save-field' });
  const saveEolLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'save-eol-select' },
  });
  const saveEolSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'save-eol-select' },
  });
  const saveEolLfOption = createEl('option', { attrs: { value: 'LF' } });
  const saveEolCrLfOption = createEl('option', { attrs: { value: 'CRLF' } });
  saveEolSelect.append(saveEolLfOption, saveEolCrLfOption);
  saveEolField.append(saveEolLabel, saveEolSelect);

  const saveDeclBox = createEl('div', { className: 'save-decl-box' });
  saveDeclBox.hidden = true;
  const saveDeclRow = createEl('div', { className: 'save-checkbox-row' });
  const saveDeclCheckbox = createEl('input', {
    attrs: { id: 'save-update-decl-checkbox', type: 'checkbox' },
  });
  const saveDeclLabel = createEl('label', {
    attrs: { for: 'save-update-decl-checkbox' },
  });
  saveDeclRow.append(saveDeclCheckbox, saveDeclLabel);
  const saveDeclDetail = createEl('p', { className: 'save-hint' });
  saveDeclBox.append(saveDeclRow, saveDeclDetail);

  const saveErrorBox = createEl('p', {
    className: 'save-error',
    attrs: { role: 'alert' },
  });
  saveErrorBox.hidden = true;

  saveBody.append(
    saveLegacyNotice,
    saveProject.destField,
    saveFilenameField,
    saveEncodingField,
    saveBomGroup,
    saveEolField,
    saveDeclBox,
    saveProject.overwriteRow,
    saveErrorBox,
  );

  const saveFooter = createEl('div', { className: 'about-footer save-footer' });
  const saveCancelBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { type: 'button' },
  });
  const saveConfirmBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { type: 'submit' },
  });
  saveFooter.append(saveCancelBtn, saveConfirmBtn);

  saveForm.append(saveHeader, saveBody, saveFooter);
  saveDialog.appendChild(saveForm);
  workbench.appendChild(saveDialog);

  const closeTabDialog = createEl('dialog', {
    className: 'about-dialog confirm-close-dialog',
    attrs: {
      id: 'close-tab-dialog',
      'aria-labelledby': 'close-tab-dialog-title',
      'aria-describedby': 'close-tab-dialog-message',
    },
  });
  const closeTabDialogHeader = createEl('div', { className: 'about-header' });
  const closeTabDialogTitle = createEl('h2', {
    className: 'about-title',
    attrs: { id: 'close-tab-dialog-title' },
  });
  closeTabDialogHeader.appendChild(closeTabDialogTitle);
  const closeTabDialogBody = createEl('div', { className: 'about-body' });
  const closeTabDialogMessage = createEl('p', {
    attrs: { id: 'close-tab-dialog-message' },
  });
  closeTabDialogBody.appendChild(closeTabDialogMessage);
  const closeTabDialogFooter = createEl('div', { className: 'about-footer save-footer' });
  const closeTabKeepBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'close-tab-keep-button', type: 'button' },
  });
  const closeTabDiscardBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'close-tab-discard-button', type: 'button' },
  });
  closeTabDialogFooter.append(closeTabKeepBtn, closeTabDiscardBtn);
  closeTabDialog.append(closeTabDialogHeader, closeTabDialogBody, closeTabDialogFooter);
  workbench.appendChild(closeTabDialog);

  return {
    workbench,
    skipLink,
    titleBar,
    appTitle,
    toolbar,
    actionsGroup,
    fileInput,
    openBtn,
    saveBtn,
    sampleBtn,
    formatBtn,
    searchBtn,
    checkBtn,
    projectBtn,
    explorerPane,
    explorerHeading,
    explorerBody,
    snippetGroup,
    snippetLabel,
    snippetSelect,
    snippetOptionElements,
    insertSnippetBtn,
    aboutBtn,
    settingsGroup,
    langGroup,
    langLabel,
    langSelect,
    themeGroup,
    themeLabel,
    themeSelect,
    themeOptionElements,
    themeModes,
    encodingGroup,
    encodingLabel,
    encodingSelect,
    encodingAutoOption,
    indentGroup,
    indentLabel,
    indentSelect,
    indentOptionElements,
    indentStyles,
    workspace,
    editorPane,
    editorHeading,
    tabBar,
    tabList,
    tabBarActions,
    closeTabBtn,
    newTabBtn,
    editorTabPanel,
    cmHost,
    diagnosticsPane,
    diagHeading,
    sideTabBar,
    sideTabList,
    diagSideTabBtn,
    outlineSideTabBtn,
    statsSideTabBtn,
    treemapSideTabBtn,
    diagnosticsBody,
    resultBox,
    repairBar,
    copyRepairBtn,
    saveRepairBtn,
    repairStatus,
    diagListContainer,
    outlineBody,
    statsBody,
    treemapBody,
    statusBar,
    statusFields,
    statusStateField,
    statusCountField,
    statusEncodingField,
    statusXpathField,
    statusLangField,
    statusHandoffField,
    statusPrivacyField,
    braceglassBtn,
    aboutDialog,
    aboutHeader,
    aboutTitle,
    aboutBody,
    aboutVersionP,
    aboutLicenseP,
    aboutPrivacyP,
    aboutNoticesTextNode,
    aboutNoticesLink,
    noticesParagraph,
    aboutFooter,
    aboutCloseBtn,
    saveDialog,
    saveForm,
    saveHeader,
    saveTitle,
    saveBody,
    saveLegacyNotice,
    saveFilenameField,
    saveFilenameLabel,
    saveFilenameInput,
    saveEncodingField,
    saveEncodingLabel,
    saveEncodingSelect,
    saveBomGroup,
    saveBomRow,
    saveBomCheckbox,
    saveBomLabel,
    saveBomHint,
    saveEolField,
    saveEolLabel,
    saveEolSelect,
    saveEolLfOption,
    saveEolCrLfOption,
    saveDeclBox,
    saveDeclRow,
    saveDeclCheckbox,
    saveDeclLabel,
    saveDeclDetail,
    saveErrorBox,
    saveFooter,
    saveCancelBtn,
    saveConfirmBtn,
    closeTabDialog,
    closeTabDialogHeader,
    closeTabDialogTitle,
    closeTabDialogBody,
    closeTabDialogMessage,
    closeTabDialogFooter,
    closeTabKeepBtn,
    closeTabDiscardBtn,
    xsd,
    dtd,
    schematron,
    xslt,
    diff,
    diagram,
    explorer,
    schemaRef,
    projectSearch,
    saveProject,
    xpath,
  };
}

export type WorkbenchDom = ReturnType<typeof buildWorkbenchDom>;
