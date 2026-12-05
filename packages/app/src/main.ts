import {
  formatCodeUnitHex,
  formatMessage,
  inspectXmlDeclarationForSave,
  type Diagnostic,
  type IndentStyle,
  type LocaleCode,
  type LoneSurrogateLocation,
  type MessageCatalog,
  type SaveEncoding,
  type WellFormednessResult,
  type XmlDeclarationSaveCheck,
} from '@xmlens/core';
import {
  createAnalysisWorkerClient,
  createWellFormednessWorkerClient,
  createXPathWorkerClient,
} from '@xmlens/workers';
import { h, render } from 'preact';
import enCatalog from '../../../locales/en.json';
import jaCatalog from '../../../locales/ja.json';
import {
  classifyFormatFailure,
  decodeXmlBytes,
  ENCODING_OVERRIDE_OPTIONS,
  enforceFormattedByteLimit,
  loadAndDecodeXmlFile,
  normalizeDecodedTextForEditor,
  resolveFormatWorkerOptions,
  shouldDiscardAsyncFormatResult,
  utf8ByteLength,
  type DecodeXmlResult,
  type EncodingOverride,
} from './decodeXml';
import { mountXmlEditor, type XmlEditor, type XmlEditorState } from './editor/xmlEditor';
import { buildCodeMirrorPhrases } from './editor/xmlEditorCore';
import { OutlinePanel } from './outline/OutlinePanel';
import { createOutlineStore, type SideInspectorTab } from './outline/outlineStore';
import {
  computeOutlineSourceSignature,
  OUTLINE_DEBOUNCE_MS,
  shouldDiscardAsyncOutlineResult,
} from './outline/outlineTreeModel';
import {
  getDefaultSavePreferences,
  isLineEnding,
  isSaveEncoding,
  prepareXmlSaveBytes,
  sanitizeDownloadFilename,
  SAVE_ENCODING_OPTIONS,
  triggerBlobDownload,
} from './saveXml';
import { BASIC_XML_SNIPPETS, findSnippetById, type BasicSnippetId } from './snippets';
import { shouldDiscardAsyncStatsResult, STATS_DEBOUNCE_MS } from './stats/statsModel';
import { StatsPanel } from './stats/StatsPanel';
import { createStatsStore } from './stats/statsStore';
import './styles.css';
import {
  activateTab,
  closeTab,
  createInitialTabsManager,
  createNewTab,
  findTabById,
  formatTabDisplayLabel,
  getActiveTab,
  getAdjacentTabId,
  getTabBaseName,
  openTabForFile,
  renameTabFilename,
  shouldConfirmTabClose,
  updateTab,
  type DocumentTabState,
  type TabsManagerState,
} from './tabsModel';
import { shouldDiscardAsyncTreemapResult, TREEMAP_DEBOUNCE_MS } from './treemap/treemapModel';
import { TreemapPanel } from './treemap/TreemapPanel';
import { createTreemapStore } from './treemap/treemapStore';
import {
  buildValidationViewModel,
  resolveEffectiveXPathStatus,
  resolveStatusBarState,
  transitionDocumentEditState,
  type ValidationMessageKey,
  type ValidationStatus,
} from './validationView';
import {
  resolveCursorXPathFromOutline,
  shouldDiscardAsyncXPathResult,
  XPATH_DEBOUNCE_MS,
  xpathStatusFromWorkerOutcome,
} from './xpathCursor';

type ThemeMode = 'light' | 'dark' | 'high-contrast';

const CATALOGS: Readonly<Record<LocaleCode, MessageCatalog>> = {
  en: enCatalog,
  ja: jaCatalog,
};

const APP_VERSION = '0.1.0';
const STORAGE_LANG_KEY = 'xmlens.locale';
const STORAGE_THEME_KEY = 'xmlens.theme';
const MAX_PREVIEW_BYTES = 1024 * 1024;
const INPUT_DEBOUNCE_MS = 300;

function detectInitialLocale(): LocaleCode {
  const params = new URLSearchParams(window.location.search);
  const queryLang = params.get('lang');
  if (queryLang === 'en' || queryLang === 'ja') {
    return queryLang;
  }

  try {
    const saved = window.localStorage.getItem(STORAGE_LANG_KEY);
    if (saved === 'en' || saved === 'ja') {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions.
  }

  return navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

function detectInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'high-contrast') {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: {
    className?: string;
    text?: string;
    attrs?: Readonly<Record<string, string>>;
  },
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (options?.className) {
    el.className = options.className;
  }
  if (options?.text !== undefined) {
    el.textContent = options.text;
  }
  if (options?.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      el.setAttribute(k, v);
    }
  }
  return el;
}

function isEncodingOverride(value: string): value is EncodingOverride {
  return (ENCODING_OVERRIDE_OPTIONS as readonly string[]).includes(value);
}

function isIndentStyle(value: string): value is IndentStyle {
  return value === 'spaces-2' || value === 'spaces-4' || value === 'tab';
}

function mountApp(): void {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }

  let locale: LocaleCode = detectInitialLocale();
  let theme: ThemeMode = detectInitialTheme();
  let encodingOverride: EncodingOverride = 'auto';
  let indentStyle: IndentStyle = 'spaces-2';

  let tabsManager: TabsManagerState<XmlEditorState> = createInitialTabsManager<XmlEditorState>();
  const pendingRecheckTabIds = new Set<string>();
  const pendingOutlineTabIds = new Set<string>();
  const pendingStatsTabIds = new Set<string>();
  const staleStatsTabIds = new Set<string>();
  const pendingTreemapTabIds = new Set<string>();
  const staleTreemapTabIds = new Set<string>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let xpathDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let outlineDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let statsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let treemapDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  let activeSaveLegacyEncoding: string | undefined;
  let activeSaveDeclCheck: XmlDeclarationSaveCheck | null = null;
  let activeSaveSelectedEncoding: SaveEncoding = 'UTF-8';
  let activeSaveLoneSurrogate: LoneSurrogateLocation | null = null;

  let pendingCloseTabId: string | null = null;
  let pendingCloseReturnFocusEl: HTMLElement | null = null;
  let pendingCloseTabName = '';
  let restoreFocusOnCloseCancel = false;

  const spawnXmlWorker = (): Worker =>
    new Worker(new URL('../../workers/src/xmlWorker.ts', import.meta.url), { type: 'module' });
  const workerClient = createWellFormednessWorkerClient(spawnXmlWorker);
  const xpathWorkerClient = createXPathWorkerClient(spawnXmlWorker);
  const analysisWorkerClient = createAnalysisWorkerClient(spawnXmlWorker);
  const statsWorkerClient = createAnalysisWorkerClient(spawnXmlWorker);
  const treemapWorkerClient = createAnalysisWorkerClient(spawnXmlWorker);
  const outlineStore = createOutlineStore({
    initialTabId: tabsManager.activeTabId,
    initialLocale: locale,
  });
  const statsStore = createStatsStore({
    initialTabId: tabsManager.activeTabId,
    initialLocale: locale,
  });
  const treemapStore = createTreemapStore({
    initialTabId: tabsManager.activeTabId,
    initialLocale: locale,
  });
  let editor: XmlEditor | null = null;

  const t = (
    key: ValidationMessageKey,
    params?: Readonly<Record<string, string | number>>,
  ): string => formatMessage(CATALOGS[locale], CATALOGS.en, key, params);

  const severityLabel = (severity: Diagnostic['severity']): string => {
    if (severity === 'error') {
      return t('severity.error');
    }
    if (severity === 'warning') {
      return t('severity.warning');
    }
    return t('severity.info');
  };

  const applyDocumentAttributes = (): void => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.theme = theme;
    document.title = `${t('app.name')} — ${t('app.tagline')}`;
  };

  // Build workbench DOM once so locale switches update text/attributes in-place without
  // destroying editor state, Undo history, focus, or active dialogs.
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

  const aboutBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'about-button', type: 'button' },
  });

  actionsGroup.append(
    fileInput,
    openBtn,
    saveBtn,
    sampleBtn,
    formatBtn,
    searchBtn,
    checkBtn,
    createEl('span', { className: 'toolbar-sep', attrs: { 'aria-hidden': 'true' } }),
    snippetGroup,
    createEl('span', { className: 'toolbar-sep', attrs: { 'aria-hidden': 'true' } }),
    aboutBtn,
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
    opt.selected = locale === code;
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
    opt.selected = theme === mode;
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
    opt.selected = encodingOverride === optionValue;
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
    opt.selected = indentStyle === styleValue;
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
  sideTabList.append(diagSideTabBtn, outlineSideTabBtn, statsSideTabBtn, treemapSideTabBtn);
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
  diagnosticsBody.append(resultBox, diagListContainer);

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

  diagnosticsPane.append(diagnosticsBody, outlineBody, statsBody, treemapBody);

  workspace.append(editorPane, diagnosticsPane);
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
  statusFields.append(
    statusStateField,
    statusCountField,
    statusEncodingField,
    statusXpathField,
    statusLangField,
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
    saveFilenameField,
    saveEncodingField,
    saveBomGroup,
    saveEolField,
    saveDeclBox,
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

  root.replaceChildren(workbench);

  const getCurrentTab = (): DocumentTabState<XmlEditorState> => getActiveTab(tabsManager);

  const saveActiveEditorSnapshot = (): void => {
    const currentState = editor?.getState();
    if (!currentState) {
      return;
    }
    const activeId = tabsManager.activeTabId;
    tabsManager = updateTab(tabsManager, activeId, (tab) => ({
      ...tab,
      editorState: currentState,
    }));
  };

  const clearDebounce = (): void => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const clearXPathDebounce = (): void => {
    if (xpathDebounceTimer !== null) {
      clearTimeout(xpathDebounceTimer);
      xpathDebounceTimer = null;
    }
  };

  const clearOutlineDebounce = (): void => {
    if (outlineDebounceTimer !== null) {
      clearTimeout(outlineDebounceTimer);
      outlineDebounceTimer = null;
    }
  };

  const clearStatsDebounce = (): void => {
    if (statsDebounceTimer !== null) {
      clearTimeout(statsDebounceTimer);
      statsDebounceTimer = null;
    }
  };

  const clearTreemapDebounce = (): void => {
    if (treemapDebounceTimer !== null) {
      clearTimeout(treemapDebounceTimer);
      treemapDebounceTimer = null;
    }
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
    tabsManager = updateTab(tabsManager, tabId, (tab) => ({
      ...tab,
      xpathEpoch: tab.xpathEpoch + 1,
      xpathStatus: { kind: 'none' },
    }));
    if (tabId === tabsManager.activeTabId) {
      clearXPathDebounce();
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
        CATALOGS[locale],
        CATALOGS.en,
        diag.messageKey,
        diag.params,
      );
      jumpBtn.appendChild(createEl('span', { className: 'diag-text', text: localizedMsg }));

      jumpBtn.addEventListener('click', () => {
        editor?.setSelection(diag.range?.offset ?? 0, {
          focus: true,
          scrollIntoView: true,
        });
        scheduleXPathLookupForTab(tabsManager.activeTabId, 0);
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
    formatMessage(CATALOGS[locale], CATALOGS.en, diag.messageKey, diag.params);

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
    renderDiagnosticsList(viewModel.diagnostics, viewModel.truncatedDiagnostics);
    editor?.setDiagnostics(viewModel.diagnostics, formatDiagnosticMessage);
    updateXPathStatusView();
  };

  const setTabCheckingState = (tabId: string): void => {
    tabsManager = updateTab(tabsManager, tabId, (tab) => ({
      ...tab,
      isProcessing: true,
    }));
    if (tabId === tabsManager.activeTabId) {
      statusStateField.textContent = t('statusBar.checking');
    }
  };

  const renderTabBar = (): void => {
    const activeTab = getCurrentTab();
    const tabButtons: HTMLButtonElement[] = [];

    for (const tab of tabsManager.tabs) {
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
        switchToTab(tab.id);
      });
      btn.addEventListener('auxclick', (event) => {
        if (event.button === 1) {
          event.preventDefault();
          requestCloseTab(tab.id, btn);
        }
      });
      tabButtons.push(btn);
    }

    tabList.replaceChildren(...tabButtons);
    editorTabPanel.setAttribute('aria-labelledby', `tab-btn-${activeTab.id}`);
    closeTabBtn.setAttribute('aria-label', `${t('tabs.closeTab')}: ${getTabBaseName(activeTab)}`);
  };

  const updateSaveDeclarationLocaleText = (): void => {
    if (activeSaveDeclCheck === null || !activeSaveDeclCheck.needsUpdate) {
      return;
    }
    saveDeclLabel.textContent = t('save.updateDecl', { encoding: activeSaveSelectedEncoding });
    saveDeclDetail.textContent =
      activeSaveDeclCheck.declaredEncoding !== undefined
        ? t('save.updateDeclDetail', { declared: activeSaveDeclCheck.declaredEncoding })
        : t('save.addDeclEncodingDetail');
  };

  const updateSaveDynamicLocaleText = (): void => {
    if (activeSaveLegacyEncoding !== undefined) {
      saveLegacyNotice.textContent = t('save.legacyNotice', {
        encoding: activeSaveLegacyEncoding,
      });
    }
    updateSaveDeclarationLocaleText();
    if (activeSaveLoneSurrogate !== null) {
      saveErrorBox.textContent = t('save.loneSurrogateError', {
        codeUnit: formatCodeUnitHex(activeSaveLoneSurrogate.codeUnit),
        line: activeSaveLoneSurrogate.line,
        column: activeSaveLoneSurrogate.column,
        offset: activeSaveLoneSurrogate.offset,
      });
    }
  };

  const updateCloseTabDialogLocaleText = (): void => {
    closeTabDialogTitle.textContent = t('tabs.confirmCloseTitle');
    closeTabDialogMessage.textContent = t('tabs.confirmCloseMessage', {
      name: pendingCloseTabName,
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

    editor?.setAriaLabel(t('pane.editorHeading'));
    editor?.setPlaceholder(t('preview.placeholder'));
    editor?.setPhrases(buildCodeMirrorPhrases(CATALOGS[locale], CATALOGS.en));
    diagHeading.textContent = t('pane.diagnosticsHeading');
    sideTabList.setAttribute('aria-label', t('sideTabs.label'));
    diagSideTabBtn.textContent = t('sideTabs.diagnostics');
    outlineSideTabBtn.textContent = t('sideTabs.outline');
    statsSideTabBtn.textContent = t('sideTabs.stats');
    treemapSideTabBtn.textContent = t('sideTabs.treemap');
    outlineStore.setLocale(locale);
    statsStore.setLocale(locale);
    treemapStore.setLocale(locale);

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

    updateStatusViews();
  };

  const runXPathLookupForTab = async (
    tabId: string,
    xmlText: string,
    cursorOffset: number,
  ): Promise<void> => {
    let requestEpoch = 0;
    tabsManager = updateTab(tabsManager, tabId, (tab) => {
      requestEpoch = tab.xpathEpoch + 1;
      return { ...tab, xpathEpoch: requestEpoch };
    });

    const targetTab = findTabById(tabsManager, tabId);
    if (!targetTab) {
      return;
    }

    const isActive = tabId === tabsManager.activeTabId;
    if (
      !isActive ||
      editor?.isComposing() ||
      xmlText.trim().length === 0 ||
      utf8ByteLength(xmlText) > MAX_PREVIEW_BYTES ||
      targetTab.validationStatus.kind === 'decode-error' ||
      targetTab.validationStatus.kind === 'too-large' ||
      targetTab.validationStatus.kind === 'read-error'
    ) {
      xpathWorkerClient.cancel();
      if (!editor?.isComposing()) {
        tabsManager = updateTab(tabsManager, tabId, (tab) => ({
          ...tab,
          xpathStatus: { kind: 'none' },
        }));
        if (tabId === tabsManager.activeTabId) {
          updateXPathStatusView();
        }
      }
      return;
    }

    const outlineEntry = outlineStore.getEntry(tabId);
    const outlineResolution = resolveCursorXPathFromOutline({
      outlineState: outlineEntry.outlineState,
      outlineSourceSignature: outlineEntry.sourceSignature,
      currentText: xmlText,
      currentOffset: cursorOffset,
      isComposing: editor?.isComposing() ?? false,
    });
    if (outlineResolution.usedOutline) {
      xpathWorkerClient.cancel();
      tabsManager = updateTab(tabsManager, tabId, (tab) => ({
        ...tab,
        xpathStatus: outlineResolution.status,
      }));
      updateXPathStatusView();
      return;
    }

    const outcome = await xpathWorkerClient.getXPathAtOffset(xmlText, cursorOffset);
    const latestTab = findTabById(tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncXPathResult({
        requestEpoch,
        currentEpoch: latestTab.xpathEpoch,
        sentText: xmlText,
        sentOffset: cursorOffset,
        currentText: editor?.getText() ?? '',
        currentOffset: editor?.headOffset() ?? 0,
        isComposing: editor?.isComposing() ?? false,
      })
    ) {
      return;
    }

    tabsManager = updateTab(tabsManager, tabId, (tab) => ({
      ...tab,
      xpathStatus: xpathStatusFromWorkerOutcome(outcome),
    }));
    updateXPathStatusView();
  };

  function scheduleXPathLookupForTab(tabId: string, delayMs: number = XPATH_DEBOUNCE_MS): void {
    clearXPathDebounce();
    xpathWorkerClient.cancel();
    if (tabId !== tabsManager.activeTabId || editor?.isComposing()) {
      return;
    }
    const currentText = editor?.getText() ?? '';
    const currentOffset = editor?.headOffset() ?? 0;
    if (delayMs <= 0) {
      void runXPathLookupForTab(tabId, currentText, currentOffset);
      return;
    }
    xpathDebounceTimer = setTimeout(() => {
      xpathDebounceTimer = null;
      if (tabId !== tabsManager.activeTabId || editor?.isComposing()) {
        return;
      }
      void runXPathLookupForTab(tabId, editor?.getText() ?? '', editor?.headOffset() ?? 0);
    }, delayMs);
  }

  const runOutlineBuildForTab = async (tabId: string, xmlText: string): Promise<void> => {
    const targetTab = findTabById(tabsManager, tabId);
    if (!targetTab || tabId !== tabsManager.activeTabId) {
      return;
    }
    if (editor?.isComposing()) {
      pendingOutlineTabIds.add(tabId);
      return;
    }
    if (
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      outlineStore.applyValidationStatus(tabId, targetTab.validationStatus);
      return;
    }

    const requestEpoch = outlineStore.beginRequest(tabId);
    const outcome = await analysisWorkerClient.buildOutline(xmlText);
    const latestTab = findTabById(tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncOutlineResult({
        requestEpoch,
        currentEpoch: outlineStore.getEntry(tabId).outlineEpoch,
        sentText: xmlText,
        currentText: editor?.getText() ?? '',
        isComposing: editor?.isComposing() ?? false,
      }) ||
      latestTab.validationStatus.kind !== 'checked' ||
      !latestTab.validationStatus.result.wellFormed
    ) {
      outlineStore.finishCancelledOrDiscarded(tabId);
      if (editor?.isComposing()) {
        pendingOutlineTabIds.add(tabId);
      }
      return;
    }

    outlineStore.applyWorkerOutcome(tabId, outcome, {
      sourceSignature: computeOutlineSourceSignature(xmlText),
    });
    outlineStore.syncFromCaretOffset(tabId, editor?.headOffset() ?? 0);
  };

  function scheduleOutlineBuildForTab(
    tabId: string,
    xmlText: string,
    delayMs: number = OUTLINE_DEBOUNCE_MS,
  ): void {
    clearOutlineDebounce();
    analysisWorkerClient.cancel();
    if (tabId !== tabsManager.activeTabId) {
      pendingOutlineTabIds.add(tabId);
      return;
    }
    if (editor?.isComposing()) {
      pendingOutlineTabIds.add(tabId);
      return;
    }
    const targetTab = findTabById(tabsManager, tabId);
    if (
      !targetTab ||
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      return;
    }
    pendingOutlineTabIds.delete(tabId);
    if (delayMs <= 0) {
      void runOutlineBuildForTab(tabId, xmlText);
      return;
    }
    outlineDebounceTimer = setTimeout(() => {
      outlineDebounceTimer = null;
      if (tabId !== tabsManager.activeTabId) {
        pendingOutlineTabIds.add(tabId);
        return;
      }
      if (editor?.isComposing()) {
        pendingOutlineTabIds.add(tabId);
        return;
      }
      void runOutlineBuildForTab(tabId, editor?.getText() ?? '');
    }, delayMs);
  }

  const runStatsBuildForTab = async (tabId: string, xmlText: string): Promise<void> => {
    const targetTab = findTabById(tabsManager, tabId);
    if (!targetTab || tabId !== tabsManager.activeTabId) {
      return;
    }
    if (outlineStore.activeSideTab.value !== 'stats') {
      staleStatsTabIds.add(tabId);
      return;
    }
    if (editor?.isComposing()) {
      pendingStatsTabIds.add(tabId);
      return;
    }
    if (
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      staleStatsTabIds.delete(tabId);
      statsStore.applyValidationStatus(tabId, targetTab.validationStatus);
      return;
    }

    const requestEpoch = statsStore.beginRequest(tabId);
    const outcome = await statsWorkerClient.computeStats(xmlText);
    const latestTab = findTabById(tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncStatsResult({
        requestEpoch,
        currentEpoch: statsStore.getEntry(tabId).statsEpoch,
        sentText: xmlText,
        currentText: editor?.getText() ?? '',
        isComposing: editor?.isComposing() ?? false,
      }) ||
      latestTab.validationStatus.kind !== 'checked' ||
      !latestTab.validationStatus.result.wellFormed
    ) {
      statsStore.finishCancelledOrDiscarded(tabId);
      if (editor?.isComposing()) {
        pendingStatsTabIds.add(tabId);
      }
      return;
    }

    staleStatsTabIds.delete(tabId);
    statsStore.applyWorkerOutcome(tabId, outcome);
  };

  function scheduleStatsBuildForTab(
    tabId: string,
    xmlText: string,
    delayMs: number = STATS_DEBOUNCE_MS,
  ): void {
    clearStatsDebounce();
    statsWorkerClient.cancel();
    if (tabId !== tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'stats') {
      staleStatsTabIds.add(tabId);
      return;
    }
    if (editor?.isComposing()) {
      pendingStatsTabIds.add(tabId);
      return;
    }
    const targetTab = findTabById(tabsManager, tabId);
    if (
      !targetTab ||
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      return;
    }
    pendingStatsTabIds.delete(tabId);
    if (delayMs <= 0) {
      void runStatsBuildForTab(tabId, xmlText);
      return;
    }
    statsDebounceTimer = setTimeout(() => {
      statsDebounceTimer = null;
      if (tabId !== tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'stats') {
        staleStatsTabIds.add(tabId);
        return;
      }
      if (editor?.isComposing()) {
        pendingStatsTabIds.add(tabId);
        return;
      }
      void runStatsBuildForTab(tabId, editor?.getText() ?? '');
    }, delayMs);
  }

  const runTreemapBuildForTab = async (tabId: string, xmlText: string): Promise<void> => {
    const targetTab = findTabById(tabsManager, tabId);
    if (!targetTab || tabId !== tabsManager.activeTabId) {
      return;
    }
    if (outlineStore.activeSideTab.value !== 'treemap') {
      staleTreemapTabIds.add(tabId);
      return;
    }
    if (editor?.isComposing()) {
      pendingTreemapTabIds.add(tabId);
      return;
    }
    if (
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      staleTreemapTabIds.delete(tabId);
      treemapStore.applyValidationStatus(tabId, targetTab.validationStatus);
      return;
    }

    const requestEpoch = treemapStore.beginRequest(tabId);
    const outcome = await treemapWorkerClient.buildOutline(xmlText);
    const latestTab = findTabById(tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncTreemapResult({
        requestEpoch,
        currentEpoch: treemapStore.getEntry(tabId).treemapEpoch,
        sentText: xmlText,
        currentText: editor?.getText() ?? '',
        isComposing: editor?.isComposing() ?? false,
      }) ||
      latestTab.validationStatus.kind !== 'checked' ||
      !latestTab.validationStatus.result.wellFormed
    ) {
      treemapStore.finishCancelledOrDiscarded(tabId);
      if (editor?.isComposing()) {
        pendingTreemapTabIds.add(tabId);
      }
      return;
    }

    staleTreemapTabIds.delete(tabId);
    treemapStore.applyWorkerOutcome(tabId, outcome);
    treemapStore.syncFromCaretOffset(tabId, editor?.headOffset() ?? 0);
  };

  function scheduleTreemapBuildForTab(
    tabId: string,
    xmlText: string,
    delayMs: number = TREEMAP_DEBOUNCE_MS,
  ): void {
    clearTreemapDebounce();
    treemapWorkerClient.cancel();
    if (tabId !== tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'treemap') {
      staleTreemapTabIds.add(tabId);
      return;
    }
    if (editor?.isComposing()) {
      pendingTreemapTabIds.add(tabId);
      return;
    }
    const targetTab = findTabById(tabsManager, tabId);
    if (
      !targetTab ||
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      return;
    }
    pendingTreemapTabIds.delete(tabId);
    if (delayMs <= 0) {
      void runTreemapBuildForTab(tabId, xmlText);
      return;
    }
    treemapDebounceTimer = setTimeout(() => {
      treemapDebounceTimer = null;
      if (tabId !== tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'treemap') {
        staleTreemapTabIds.add(tabId);
        return;
      }
      if (editor?.isComposing()) {
        pendingTreemapTabIds.add(tabId);
        return;
      }
      void runTreemapBuildForTab(tabId, editor?.getText() ?? '');
    }, delayMs);
  }

  const runWorkerCheckForTab = async (
    tabId: string,
    xmlText: string,
    checkOptions?: {
      readonly assumedEncoding?: string;
      readonly preDiagnostics?: readonly Diagnostic[];
    },
  ): Promise<void> => {
    let epoch = 0;
    tabsManager = updateTab(tabsManager, tabId, (tab) => {
      epoch = tab.checkEpoch + 1;
      return { ...tab, checkEpoch: epoch };
    });

    const trimmed = xmlText.trim();
    if (!trimmed) {
      workerClient.cancel();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      pendingOutlineTabIds.delete(tabId);
      pendingStatsTabIds.delete(tabId);
      staleStatsTabIds.delete(tabId);
      pendingTreemapTabIds.delete(tabId);
      staleTreemapTabIds.delete(tabId);
      tabsManager = updateTab(tabsManager, tabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: { kind: 'empty' },
      }));
      outlineStore.applyValidationStatus(tabId, { kind: 'empty' });
      statsStore.applyValidationStatus(tabId, { kind: 'empty' });
      treemapStore.applyValidationStatus(tabId, { kind: 'empty' });
      if (tabId === tabsManager.activeTabId) {
        updateStatusViews();
      }
      return;
    }

    if (utf8ByteLength(xmlText) > MAX_PREVIEW_BYTES) {
      workerClient.cancel();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      pendingOutlineTabIds.delete(tabId);
      pendingStatsTabIds.delete(tabId);
      staleStatsTabIds.delete(tabId);
      pendingTreemapTabIds.delete(tabId);
      staleTreemapTabIds.delete(tabId);
      tabsManager = updateTab(tabsManager, tabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: { kind: 'too-large', limitMb: 1 },
      }));
      outlineStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      statsStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      treemapStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      if (tabId === tabsManager.activeTabId) {
        updateStatusViews();
      }
      return;
    }

    setTabCheckingState(tabId);
    const workerOptions =
      checkOptions?.assumedEncoding !== undefined
        ? { assumedEncoding: checkOptions.assumedEncoding }
        : undefined;
    const outcome = await workerClient.check(xmlText, workerOptions);
    const latestTab = findTabById(tabsManager, tabId);
    if (!latestTab || latestTab.checkEpoch !== epoch || outcome.status === 'cancelled') {
      return;
    }

    let nextValidationStatus: ValidationStatus;
    if (outcome.status === 'ok') {
      const preDiags = checkOptions?.preDiagnostics ?? [];
      const result: WellFormednessResult =
        preDiags.length > 0
          ? {
              ...outcome.result,
              diagnostics: [...preDiags, ...outcome.result.diagnostics],
            }
          : outcome.result;
      nextValidationStatus = { kind: 'checked', result };
    } else if (outcome.status === 'timeout') {
      nextValidationStatus = { kind: 'worker-timeout' };
    } else {
      nextValidationStatus = { kind: 'worker-error', detail: outcome.message };
    }

    tabsManager = updateTab(tabsManager, tabId, (tab) => ({
      ...tab,
      isProcessing: false,
      validationStatus: nextValidationStatus,
    }));

    if (tabId === tabsManager.activeTabId) {
      updateStatusViews();
    }

    if (nextValidationStatus.kind === 'checked' && nextValidationStatus.result.wellFormed) {
      scheduleOutlineBuildForTab(tabId, xmlText, OUTLINE_DEBOUNCE_MS);
      if (outlineStore.activeSideTab.value === 'stats' && tabId === tabsManager.activeTabId) {
        scheduleStatsBuildForTab(tabId, xmlText, STATS_DEBOUNCE_MS);
      } else {
        clearStatsDebounce();
        statsWorkerClient.cancel();
        staleStatsTabIds.add(tabId);
      }
      if (outlineStore.activeSideTab.value === 'treemap' && tabId === tabsManager.activeTabId) {
        scheduleTreemapBuildForTab(tabId, xmlText, TREEMAP_DEBOUNCE_MS);
      } else {
        clearTreemapDebounce();
        treemapWorkerClient.cancel();
        staleTreemapTabIds.add(tabId);
      }
    } else {
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      pendingOutlineTabIds.delete(tabId);
      pendingStatsTabIds.delete(tabId);
      staleStatsTabIds.delete(tabId);
      pendingTreemapTabIds.delete(tabId);
      staleTreemapTabIds.delete(tabId);
      outlineStore.applyValidationStatus(tabId, nextValidationStatus);
      statsStore.applyValidationStatus(tabId, nextValidationStatus);
      treemapStore.applyValidationStatus(tabId, nextValidationStatus);
    }
  };

  const applyDecodedBytesResultForTab = async (
    tabId: string,
    decoded: DecodeXmlResult,
  ): Promise<void> => {
    if (editor?.isComposing() || !findTabById(tabsManager, tabId)) {
      return;
    }

    if (!decoded.ok) {
      workerClient.cancel();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      pendingOutlineTabIds.delete(tabId);
      pendingStatsTabIds.delete(tabId);
      staleStatsTabIds.delete(tabId);
      pendingTreemapTabIds.delete(tabId);
      staleTreemapTabIds.delete(tabId);
      const emptyState = editor?.createEmptyState('') ?? null;
      const decodeErrorStatus: ValidationStatus = {
        kind: 'decode-error',
        failureReason: decoded.failureReason,
        encoding: decoded.encoding,
        diagnostics: decoded.diagnostics,
      };
      tabsManager = updateTab(tabsManager, tabId, (tab) => ({
        ...tab,
        editorState: emptyState,
        checkEpoch: tab.checkEpoch + 1,
        isProcessing: false,
        loadedEncodingInfo: { encoding: decoded.encoding, hasBom: decoded.hasBom },
        loadedLineEnding: 'LF',
        documentEditState: transitionDocumentEditState(tab.documentEditState, {
          type: 'file-decode-cleared',
        }),
        validationStatus: decodeErrorStatus,
      }));
      outlineStore.applyValidationStatus(tabId, decodeErrorStatus);
      statsStore.applyValidationStatus(tabId, decodeErrorStatus);
      treemapStore.applyValidationStatus(tabId, decodeErrorStatus);
      if (tabId === tabsManager.activeTabId && emptyState) {
        editor?.setState(emptyState);
      }
      clearXPathStatusForTab(tabId);
      if (tabId === tabsManager.activeTabId) {
        updateStatusViews();
        renderTabBar();
      }
      return;
    }

    // Detect dominant line ending before normalizing CRLF/CR to LF so tab EditorState, size checks,
    // worker diagnostic offsets, and CodeMirror doc share identical LF coordinates.
    const normalizedEditor = normalizeDecodedTextForEditor(decoded.text);
    if (utf8ByteLength(normalizedEditor.text) > MAX_PREVIEW_BYTES) {
      workerClient.cancel();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      pendingOutlineTabIds.delete(tabId);
      pendingStatsTabIds.delete(tabId);
      staleStatsTabIds.delete(tabId);
      pendingTreemapTabIds.delete(tabId);
      staleTreemapTabIds.delete(tabId);
      const emptyState = editor?.createEmptyState('') ?? null;
      tabsManager = updateTab(tabsManager, tabId, (tab) => ({
        ...tab,
        editorState: emptyState,
        checkEpoch: tab.checkEpoch + 1,
        isProcessing: false,
        loadedEncodingInfo: null,
        loadedLineEnding: 'LF',
        documentEditState: transitionDocumentEditState(tab.documentEditState, {
          type: 'file-decode-cleared',
        }),
        validationStatus: { kind: 'too-large', limitMb: 1 },
      }));
      outlineStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      statsStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      treemapStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      if (tabId === tabsManager.activeTabId && emptyState) {
        editor?.setState(emptyState);
      }
      clearXPathStatusForTab(tabId);
      if (tabId === tabsManager.activeTabId) {
        updateStatusViews();
        renderTabBar();
      }
      return;
    }

    const loadedState = editor?.createEmptyState(normalizedEditor.text) ?? null;
    tabsManager = updateTab(tabsManager, tabId, (tab) => ({
      ...tab,
      editorState: loadedState,
      loadedLineEnding: normalizedEditor.lineEnding,
      loadedEncodingInfo: { encoding: decoded.encoding, hasBom: decoded.hasBom },
      documentEditState: transitionDocumentEditState(tab.documentEditState, {
        type: 'file-loaded',
        assumedEncoding: decoded.assumedEncoding,
        preDiagnostics: decoded.diagnostics,
      }),
    }));
    if (tabId === tabsManager.activeTabId && loadedState) {
      editor?.setState(loadedState);
    }
    clearXPathStatusForTab(tabId);
    clearOutlineDebounce();
    clearStatsDebounce();
    clearTreemapDebounce();
    analysisWorkerClient.cancel();
    statsWorkerClient.cancel();
    treemapWorkerClient.cancel();
    pendingStatsTabIds.delete(tabId);
    staleStatsTabIds.add(tabId);
    pendingTreemapTabIds.delete(tabId);
    staleTreemapTabIds.add(tabId);
    outlineStore.applyValidationStatus(tabId, { kind: 'empty' }, { resetExpanded: true });
    statsStore.applyValidationStatus(tabId, { kind: 'empty' });
    treemapStore.applyValidationStatus(tabId, { kind: 'empty' });
    if (tabId === tabsManager.activeTabId) {
      renderTabBar();
    }
    await runWorkerCheckForTab(tabId, normalizedEditor.text, {
      assumedEncoding: decoded.assumedEncoding,
      preDiagnostics: decoded.diagnostics,
    });
  };

  const decodeAndCheckLoadedBytesForTab = async (
    tabId: string,
    bytes: Uint8Array,
  ): Promise<void> => {
    if (editor?.isComposing()) {
      return;
    }
    clearDebounce();
    const decoded = decodeXmlBytes(bytes, encodingOverride);
    await applyDecodedBytesResultForTab(tabId, decoded);
  };

  const suspendPendingTimersForTab = (tabId: string): void => {
    if (debounceTimer !== null) {
      clearDebounce();
      pendingRecheckTabIds.add(tabId);
    }
    if (outlineDebounceTimer !== null) {
      clearOutlineDebounce();
      pendingOutlineTabIds.add(tabId);
    }
    if (statsDebounceTimer !== null) {
      clearStatsDebounce();
      staleStatsTabIds.add(tabId);
    }
    if (treemapDebounceTimer !== null) {
      clearTreemapDebounce();
      staleTreemapTabIds.add(tabId);
    }
    clearXPathDebounce();
    workerClient.cancel();
    xpathWorkerClient.cancel();
    analysisWorkerClient.cancel();
    statsWorkerClient.cancel();
    treemapWorkerClient.cancel();

    if (outlineStore.getEntry(tabId).isLoading) {
      pendingOutlineTabIds.add(tabId);
    }
    if (statsStore.getEntry(tabId).isLoading) {
      staleStatsTabIds.add(tabId);
    }
    if (treemapStore.getEntry(tabId).isLoading) {
      staleTreemapTabIds.add(tabId);
    }
    outlineStore.invalidateTab(tabId);
    statsStore.invalidateTab(tabId);
    treemapStore.invalidateTab(tabId);

    const tab = findTabById(tabsManager, tabId);
    if (tab && tab.isProcessing) {
      pendingRecheckTabIds.add(tabId);
      tabsManager = updateTab(tabsManager, tabId, (current) => ({
        ...current,
        isProcessing: false,
        checkEpoch: current.checkEpoch + 1,
        xpathEpoch: current.xpathEpoch + 1,
      }));
    } else if (tab) {
      tabsManager = updateTab(tabsManager, tabId, (current) => ({
        ...current,
        xpathEpoch: current.xpathEpoch + 1,
      }));
    }
  };

  function switchToTab(targetTabId: string): void {
    if (targetTabId === tabsManager.activeTabId || !findTabById(tabsManager, targetTabId)) {
      return;
    }
    const prevTabId = tabsManager.activeTabId;
    saveActiveEditorSnapshot();
    suspendPendingTimersForTab(prevTabId);

    tabsManager = activateTab(tabsManager, targetTabId);
    outlineStore.setActiveDocTab(targetTabId);
    statsStore.setActiveDocTab(targetTabId);
    treemapStore.setActiveDocTab(targetTabId);
    let nextTab = getActiveTab(tabsManager);
    if (nextTab.editorState === null && editor) {
      const emptyState = editor.createEmptyState('');
      tabsManager = updateTab(tabsManager, nextTab.id, (tab) => ({
        ...tab,
        editorState: emptyState,
      }));
      nextTab = getActiveTab(tabsManager);
    }
    if (nextTab.editorState && editor) {
      editor.setState(nextTab.editorState);
    }

    renderTabBar();
    updateStatusViews();

    if (pendingRecheckTabIds.delete(nextTab.id)) {
      pendingOutlineTabIds.delete(nextTab.id);
      pendingStatsTabIds.delete(nextTab.id);
      pendingTreemapTabIds.delete(nextTab.id);
      const text = editor?.getText() ?? '';
      if (nextTab.loadedFileBytes !== null && !nextTab.documentEditState.isModifiedSinceLoad) {
        void runWorkerCheckForTab(nextTab.id, text, {
          ...(nextTab.documentEditState.lastAssumedEncoding !== undefined
            ? { assumedEncoding: nextTab.documentEditState.lastAssumedEncoding }
            : {}),
          preDiagnostics: nextTab.documentEditState.lastPreDiagnostics,
        });
      } else {
        void runWorkerCheckForTab(nextTab.id, text);
      }
    } else if (
      nextTab.validationStatus.kind === 'checked' &&
      nextTab.validationStatus.result.wellFormed
    ) {
      scheduleXPathLookupForTab(nextTab.id, 0);
      const outlineKind = outlineStore.getEntry(nextTab.id).outlineState.kind;
      if (
        pendingOutlineTabIds.delete(nextTab.id) ||
        (outlineKind !== 'ok' && outlineKind !== 'truncated')
      ) {
        scheduleOutlineBuildForTab(nextTab.id, editor?.getText() ?? '', 0);
      } else {
        outlineStore.syncFromCaretOffset(nextTab.id, editor?.headOffset() ?? 0);
      }
      if (outlineStore.activeSideTab.value === 'stats') {
        const statsKind = statsStore.getEntry(nextTab.id).statsState.kind;
        if (
          pendingStatsTabIds.delete(nextTab.id) ||
          staleStatsTabIds.has(nextTab.id) ||
          (statsKind !== 'ok' && statsKind !== 'truncated')
        ) {
          scheduleStatsBuildForTab(nextTab.id, editor?.getText() ?? '', 0);
        }
      }
      const treemapKind = treemapStore.getEntry(nextTab.id).treemapState.kind;
      if (outlineStore.activeSideTab.value === 'treemap') {
        if (
          pendingTreemapTabIds.delete(nextTab.id) ||
          staleTreemapTabIds.has(nextTab.id) ||
          treemapKind !== 'ok'
        ) {
          scheduleTreemapBuildForTab(nextTab.id, editor?.getText() ?? '', 0);
        } else {
          treemapStore.syncFromCaretOffset(nextTab.id, editor?.headOffset() ?? 0);
        }
      } else if (treemapKind === 'ok') {
        treemapStore.syncFromCaretOffset(nextTab.id, editor?.headOffset() ?? 0);
      }
    }
  }

  const createAndActivateBlankTab = (): void => {
    saveActiveEditorSnapshot();
    suspendPendingTimersForTab(tabsManager.activeTabId);

    const created = createNewTab(tabsManager);
    tabsManager = created.manager;
    outlineStore.setActiveDocTab(created.tab.id);
    statsStore.setActiveDocTab(created.tab.id);
    treemapStore.setActiveDocTab(created.tab.id);
    if (editor) {
      const emptyState = editor.createEmptyState('');
      tabsManager = updateTab(tabsManager, created.tab.id, (tab) => ({
        ...tab,
        editorState: emptyState,
      }));
      editor.setState(emptyState);
    }
    renderTabBar();
    updateStatusViews();
  };

  const performCloseTab = (targetTabId: string): void => {
    if (!findTabById(tabsManager, targetTabId)) {
      return;
    }
    saveActiveEditorSnapshot();
    const wasActive = targetTabId === tabsManager.activeTabId;
    if (wasActive) {
      clearDebounce();
      clearXPathDebounce();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      workerClient.cancel();
      xpathWorkerClient.cancel();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
    }
    pendingRecheckTabIds.delete(targetTabId);
    pendingOutlineTabIds.delete(targetTabId);
    pendingStatsTabIds.delete(targetTabId);
    staleStatsTabIds.delete(targetTabId);
    pendingTreemapTabIds.delete(targetTabId);
    staleTreemapTabIds.delete(targetTabId);

    tabsManager = closeTab(tabsManager, targetTabId);
    outlineStore.removeTab(targetTabId);
    statsStore.removeTab(targetTabId);
    treemapStore.removeTab(targetTabId);
    let nextActive = getActiveTab(tabsManager);
    outlineStore.setActiveDocTab(nextActive.id);
    statsStore.setActiveDocTab(nextActive.id);
    treemapStore.setActiveDocTab(nextActive.id);
    if (wasActive) {
      if (nextActive.editorState === null && editor) {
        const emptyState = editor.createEmptyState('');
        tabsManager = updateTab(tabsManager, nextActive.id, (tab) => ({
          ...tab,
          editorState: emptyState,
        }));
        nextActive = getActiveTab(tabsManager);
      }
      if (nextActive.editorState && editor) {
        editor.setState(nextActive.editorState);
      }
    }

    renderTabBar();
    updateStatusViews();

    if (wasActive && pendingRecheckTabIds.delete(nextActive.id)) {
      pendingOutlineTabIds.delete(nextActive.id);
      pendingStatsTabIds.delete(nextActive.id);
      pendingTreemapTabIds.delete(nextActive.id);
      void runWorkerCheckForTab(nextActive.id, editor?.getText() ?? '');
    } else if (
      wasActive &&
      nextActive.validationStatus.kind === 'checked' &&
      nextActive.validationStatus.result.wellFormed
    ) {
      const outlineKind = outlineStore.getEntry(nextActive.id).outlineState.kind;
      if (
        pendingOutlineTabIds.delete(nextActive.id) ||
        (outlineKind !== 'ok' && outlineKind !== 'truncated')
      ) {
        scheduleOutlineBuildForTab(nextActive.id, editor?.getText() ?? '', 0);
      } else {
        outlineStore.syncFromCaretOffset(nextActive.id, editor?.headOffset() ?? 0);
      }
      if (outlineStore.activeSideTab.value === 'stats') {
        const statsKind = statsStore.getEntry(nextActive.id).statsState.kind;
        if (
          pendingStatsTabIds.delete(nextActive.id) ||
          staleStatsTabIds.has(nextActive.id) ||
          (statsKind !== 'ok' && statsKind !== 'truncated')
        ) {
          scheduleStatsBuildForTab(nextActive.id, editor?.getText() ?? '', 0);
        }
      }
      const treemapKind = treemapStore.getEntry(nextActive.id).treemapState.kind;
      if (outlineStore.activeSideTab.value === 'treemap') {
        if (
          pendingTreemapTabIds.delete(nextActive.id) ||
          staleTreemapTabIds.has(nextActive.id) ||
          treemapKind !== 'ok'
        ) {
          scheduleTreemapBuildForTab(nextActive.id, editor?.getText() ?? '', 0);
        } else {
          treemapStore.syncFromCaretOffset(nextActive.id, editor?.headOffset() ?? 0);
        }
      } else if (treemapKind === 'ok') {
        treemapStore.syncFromCaretOffset(nextActive.id, editor?.headOffset() ?? 0);
      }
    }
  };

  function requestCloseTab(targetTabId: string, returnFocusEl?: HTMLElement | null): void {
    saveActiveEditorSnapshot();
    const targetTab = findTabById(tabsManager, targetTabId);
    if (!targetTab) {
      return;
    }

    if (!shouldConfirmTabClose(targetTab)) {
      performCloseTab(targetTabId);
      return;
    }

    pendingCloseTabId = targetTabId;
    pendingCloseTabName = getTabBaseName(targetTab);
    pendingCloseReturnFocusEl = returnFocusEl ?? null;
    restoreFocusOnCloseCancel = true;
    updateCloseTabDialogLocaleText();
    if (!closeTabDialog.open) {
      closeTabDialog.showModal();
      closeTabKeepBtn.focus();
    }
  }

  const openXmlFile = async (file: File): Promise<void> => {
    saveActiveEditorSnapshot();
    const prevActiveId = tabsManager.activeTabId;
    const activeTextEmpty = (editor?.getText().length ?? 0) === 0;
    const opened = openTabForFile(tabsManager, file.name, {
      activeTabTextEmpty: activeTextEmpty,
    });
    tabsManager = opened.manager;
    const targetTabId = opened.targetTabId;

    if (targetTabId !== prevActiveId) {
      suspendPendingTimersForTab(prevActiveId);
      outlineStore.setActiveDocTab(targetTabId);
      statsStore.setActiveDocTab(targetTabId);
      treemapStore.setActiveDocTab(targetTabId);
      if (editor) {
        const emptyState = editor.createEmptyState('');
        tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
          ...tab,
          editorState: emptyState,
        }));
        editor.setState(emptyState);
      }
    } else {
      clearDebounce();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
    }

    let fileEpoch = 0;
    tabsManager = updateTab(tabsManager, targetTabId, (tab) => {
      fileEpoch = tab.checkEpoch + 1;
      return { ...tab, checkEpoch: fileEpoch };
    });
    renderTabBar();
    updateStatusViews();

    const outcome = await loadAndDecodeXmlFile(file, MAX_PREVIEW_BYTES, encodingOverride);
    const latestTab = findTabById(tabsManager, targetTabId);
    if (!latestTab || latestTab.checkEpoch !== fileEpoch || editor?.isComposing()) {
      return;
    }

    if (outcome.status === 'too-large') {
      if (targetTabId === tabsManager.activeTabId) {
        workerClient.cancel();
        clearOutlineDebounce();
        clearStatsDebounce();
        clearTreemapDebounce();
        analysisWorkerClient.cancel();
        statsWorkerClient.cancel();
        treemapWorkerClient.cancel();
      }
      pendingOutlineTabIds.delete(targetTabId);
      pendingStatsTabIds.delete(targetTabId);
      staleStatsTabIds.delete(targetTabId);
      pendingTreemapTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      const emptyState = editor?.createEmptyState('') ?? null;
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        editorState: emptyState,
        loadedFileBytes: null,
        loadedLineEnding: 'LF',
        loadedEncodingInfo: null,
        isProcessing: false,
        documentEditState: transitionDocumentEditState(tab.documentEditState, {
          type: 'sample-loaded',
        }),
        validationStatus: { kind: 'too-large', limitMb: 1 },
      }));
      outlineStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      statsStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      treemapStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      if (targetTabId === tabsManager.activeTabId && emptyState) {
        editor?.setState(emptyState);
      }
      clearXPathStatusForTab(targetTabId);
      if (targetTabId === tabsManager.activeTabId) {
        updateStatusViews();
        renderTabBar();
      }
      return;
    }

    if (outcome.status === 'read-error') {
      if (targetTabId === tabsManager.activeTabId) {
        workerClient.cancel();
        clearOutlineDebounce();
        clearStatsDebounce();
        clearTreemapDebounce();
        analysisWorkerClient.cancel();
        statsWorkerClient.cancel();
        treemapWorkerClient.cancel();
      }
      pendingOutlineTabIds.delete(targetTabId);
      pendingStatsTabIds.delete(targetTabId);
      staleStatsTabIds.delete(targetTabId);
      pendingTreemapTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      const emptyState = editor?.createEmptyState('') ?? null;
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        editorState: emptyState,
        loadedFileBytes: null,
        loadedLineEnding: 'LF',
        loadedEncodingInfo: null,
        isProcessing: false,
        documentEditState: transitionDocumentEditState(tab.documentEditState, {
          type: 'sample-loaded',
        }),
        validationStatus: { kind: 'read-error', detail: outcome.detail },
      }));
      outlineStore.applyValidationStatus(targetTabId, {
        kind: 'read-error',
        detail: outcome.detail,
      });
      statsStore.applyValidationStatus(targetTabId, {
        kind: 'read-error',
        detail: outcome.detail,
      });
      treemapStore.applyValidationStatus(targetTabId, {
        kind: 'read-error',
        detail: outcome.detail,
      });
      if (targetTabId === tabsManager.activeTabId && emptyState) {
        editor?.setState(emptyState);
      }
      clearXPathStatusForTab(targetTabId);
      if (targetTabId === tabsManager.activeTabId) {
        updateStatusViews();
        renderTabBar();
      }
      return;
    }

    tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
      ...tab,
      loadedFileBytes: outcome.bytes,
      filename: file.name,
    }));
    await applyDecodedBytesResultForTab(targetTabId, outcome.decoded);
  };

  editor = mountXmlEditor({
    host: cmHost,
    initialText: '',
    ariaLabel: t('pane.editorHeading'),
    placeholderText: t('preview.placeholder'),
    initialPhrases: buildCodeMirrorPhrases(CATALOGS[locale], CATALOGS.en),
    onUpdate(classification) {
      const activeId = tabsManager.activeTabId;
      const currentState = editor?.getState();
      if (!currentState) {
        return;
      }

      if (classification.docChanged) {
        const currentText = currentState.doc.toString();
        const beforeModified = getCurrentTab().documentEditState.isModifiedSinceLoad;

        clearOutlineDebounce();
        clearStatsDebounce();
        clearTreemapDebounce();
        analysisWorkerClient.cancel();
        statsWorkerClient.cancel();
        treemapWorkerClient.cancel();
        outlineStore.invalidateTab(activeId);
        statsStore.invalidateTab(activeId);
        treemapStore.invalidateTab(activeId);
        staleStatsTabIds.add(activeId);
        staleTreemapTabIds.add(activeId);

        tabsManager = updateTab(tabsManager, activeId, (tab) => ({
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

        const afterModified = getCurrentTab().documentEditState.isModifiedSinceLoad;
        if (beforeModified !== afterModified) {
          renderTabBar();
        }

        if (classification.userEdited) {
          clearDebounce();
          workerClient.cancel();
          const scheduledTabId = activeId;
          const scheduledText = currentText;
          debounceTimer = setTimeout(() => {
            debounceTimer = null;
            if (scheduledTabId !== tabsManager.activeTabId) {
              pendingRecheckTabIds.add(scheduledTabId);
              return;
            }
            void runWorkerCheckForTab(scheduledTabId, scheduledText);
          }, INPUT_DEBOUNCE_MS);
        }
        scheduleXPathLookupForTab(activeId);
      } else if (classification.selectionSet) {
        tabsManager = updateTab(tabsManager, activeId, (tab) => ({
          ...tab,
          editorState: currentState,
        }));
        if (!editor?.isComposing()) {
          outlineStore.syncFromCaretOffset(activeId, currentState.selection.main.head);
          treemapStore.syncFromCaretOffset(activeId, currentState.selection.main.head);
        }
        scheduleXPathLookupForTab(activeId);
      }
    },
    onCompositionEnd() {
      const activeId = tabsManager.activeTabId;
      scheduleXPathLookupForTab(activeId);
      const activeTab = getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        pendingOutlineTabIds.delete(activeId)
      ) {
        scheduleOutlineBuildForTab(activeId, editor?.getText() ?? '', 0);
      } else {
        outlineStore.syncFromCaretOffset(activeId, editor?.headOffset() ?? 0);
      }
      if (
        outlineStore.activeSideTab.value === 'stats' &&
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        pendingStatsTabIds.delete(activeId)
      ) {
        scheduleStatsBuildForTab(activeId, editor?.getText() ?? '', 0);
      }
      if (
        outlineStore.activeSideTab.value === 'treemap' &&
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        pendingTreemapTabIds.delete(activeId)
      ) {
        scheduleTreemapBuildForTab(activeId, editor?.getText() ?? '', 0);
      } else {
        treemapStore.syncFromCaretOffset(activeId, editor?.headOffset() ?? 0);
      }
    },
    onFileDrop(droppedFile) {
      if (droppedFile) {
        void openXmlFile(droppedFile);
      }
    },
  });

  // Snapshot initial blank EditorState onto untitled:1 so every tab owns a state object.
  saveActiveEditorSnapshot();

  const sideTabsOrder: readonly SideInspectorTab[] = ['diagnostics', 'outline', 'stats', 'treemap'];
  const sideTabButtons: Readonly<Record<SideInspectorTab, HTMLButtonElement>> = {
    diagnostics: diagSideTabBtn,
    outline: outlineSideTabBtn,
    stats: statsSideTabBtn,
    treemap: treemapSideTabBtn,
  };

  const switchSideTab = (nextTab: SideInspectorTab): void => {
    outlineStore.setActiveSideTab(nextTab);
    const isDiag = nextTab === 'diagnostics';
    const isOutline = nextTab === 'outline';
    const isStats = nextTab === 'stats';
    const isTreemap = nextTab === 'treemap';

    diagSideTabBtn.classList.toggle('is-active', isDiag);
    diagSideTabBtn.setAttribute('aria-selected', isDiag ? 'true' : 'false');
    diagSideTabBtn.tabIndex = isDiag ? 0 : -1;

    outlineSideTabBtn.classList.toggle('is-active', isOutline);
    outlineSideTabBtn.setAttribute('aria-selected', isOutline ? 'true' : 'false');
    outlineSideTabBtn.tabIndex = isOutline ? 0 : -1;

    statsSideTabBtn.classList.toggle('is-active', isStats);
    statsSideTabBtn.setAttribute('aria-selected', isStats ? 'true' : 'false');
    statsSideTabBtn.tabIndex = isStats ? 0 : -1;

    treemapSideTabBtn.classList.toggle('is-active', isTreemap);
    treemapSideTabBtn.setAttribute('aria-selected', isTreemap ? 'true' : 'false');
    treemapSideTabBtn.tabIndex = isTreemap ? 0 : -1;

    diagnosticsBody.hidden = !isDiag;
    outlineBody.hidden = !isOutline;
    statsBody.hidden = !isStats;
    treemapBody.hidden = !isTreemap;

    if (isOutline) {
      const activeTab = getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        !outlineStore.getEntry(activeTab.id).isLoading
      ) {
        const outlineKind = outlineStore.getEntry(activeTab.id).outlineState.kind;
        if (outlineKind !== 'ok' && outlineKind !== 'truncated') {
          scheduleOutlineBuildForTab(activeTab.id, editor?.getText() ?? '', 0);
        } else {
          outlineStore.syncFromCaretOffset(activeTab.id, editor?.headOffset() ?? 0);
        }
      }
    } else if (isStats) {
      const activeTab = getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        !statsStore.getEntry(activeTab.id).isLoading
      ) {
        const statsKind = statsStore.getEntry(activeTab.id).statsState.kind;
        if (
          pendingStatsTabIds.delete(activeTab.id) ||
          staleStatsTabIds.has(activeTab.id) ||
          (statsKind !== 'ok' && statsKind !== 'truncated')
        ) {
          scheduleStatsBuildForTab(activeTab.id, editor?.getText() ?? '', 0);
        }
      } else if (
        activeTab.validationStatus.kind !== 'checked' ||
        !activeTab.validationStatus.result.wellFormed
      ) {
        statsStore.applyValidationStatus(activeTab.id, activeTab.validationStatus);
      }
    } else if (isTreemap) {
      const activeTab = getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        !treemapStore.getEntry(activeTab.id).isLoading
      ) {
        const treemapKind = treemapStore.getEntry(activeTab.id).treemapState.kind;
        if (
          pendingTreemapTabIds.delete(activeTab.id) ||
          staleTreemapTabIds.has(activeTab.id) ||
          treemapKind !== 'ok'
        ) {
          scheduleTreemapBuildForTab(activeTab.id, editor?.getText() ?? '', 0);
        } else {
          treemapStore.syncFromCaretOffset(activeTab.id, editor?.headOffset() ?? 0);
        }
      } else if (
        activeTab.validationStatus.kind !== 'checked' ||
        !activeTab.validationStatus.result.wellFormed
      ) {
        treemapStore.applyValidationStatus(activeTab.id, activeTab.validationStatus);
      }
    }
  };

  diagSideTabBtn.addEventListener('click', () => {
    switchSideTab('diagnostics');
  });

  outlineSideTabBtn.addEventListener('click', () => {
    switchSideTab('outline');
  });

  statsSideTabBtn.addEventListener('click', () => {
    switchSideTab('stats');
  });

  treemapSideTabBtn.addEventListener('click', () => {
    switchSideTab('treemap');
  });

  sideTabList.addEventListener('keydown', (event) => {
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      const currentIndex = sideTabsOrder.indexOf(outlineStore.activeSideTab.value);
      const safeIndex = currentIndex >= 0 ? currentIndex : 0;
      const nextTab: SideInspectorTab =
        event.key === 'Home'
          ? 'diagnostics'
          : event.key === 'End'
            ? 'treemap'
            : event.key === 'ArrowRight'
              ? (sideTabsOrder[(safeIndex + 1) % sideTabsOrder.length] ?? 'diagnostics')
              : (sideTabsOrder[(safeIndex - 1 + sideTabsOrder.length) % sideTabsOrder.length] ??
                'diagnostics');
      switchSideTab(nextTab);
      sideTabButtons[nextTab].focus();
    }
  });

  render(
    h(OutlinePanel, {
      store: outlineStore,
      catalogs: CATALOGS,
      onSelectOffset: (offset: number) => {
        editor?.setSelection(offset, {
          focus: true,
          scrollIntoView: true,
        });
        scheduleXPathLookupForTab(tabsManager.activeTabId, 0);
      },
    }),
    outlineBody,
  );

  render(
    h(StatsPanel, {
      store: statsStore,
      catalogs: CATALOGS,
      onSelectOffset: (offset: number) => {
        editor?.setSelection(offset, {
          focus: true,
          scrollIntoView: true,
        });
        scheduleXPathLookupForTab(tabsManager.activeTabId, 0);
      },
    }),
    statsBody,
  );

  render(
    h(TreemapPanel, {
      store: treemapStore,
      catalogs: CATALOGS,
      getDocumentFilename: () => getCurrentTab().filename ?? 'untitled.xml',
      onSelectOffset: (offset: number) => {
        editor?.setSelection(offset, {
          focus: true,
          scrollIntoView: true,
        });
        scheduleXPathLookupForTab(tabsManager.activeTabId, 0);
      },
    }),
    treemapBody,
  );

  window.addEventListener('pagehide', () => {
    clearDebounce();
    clearXPathDebounce();
    clearOutlineDebounce();
    clearStatsDebounce();
    clearTreemapDebounce();
    editor?.dispose();
    workerClient.dispose();
    xpathWorkerClient.dispose();
    analysisWorkerClient.dispose();
    statsWorkerClient.dispose();
    treemapWorkerClient.dispose();
    render(null, outlineBody);
    render(null, statsBody);
    render(null, treemapBody);
  });

  tabList.addEventListener('keydown', (event) => {
    const focusedTabBtn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '[role="tab"]',
    );
    if (!focusedTabBtn) {
      return;
    }
    const focusedTabId = focusedTabBtn.dataset.tabId ?? tabsManager.activeTabId;
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      const direction =
        event.key === 'ArrowLeft'
          ? 'prev'
          : event.key === 'ArrowRight'
            ? 'next'
            : event.key === 'Home'
              ? 'first'
              : 'last';
      const targetId = getAdjacentTabId(tabsManager, focusedTabId, direction);
      if (targetId) {
        switchToTab(targetId);
        tabList.querySelector<HTMLButtonElement>(`[data-tab-id="${targetId}"]`)?.focus();
      }
      return;
    }
    if (event.key === 'Delete') {
      event.preventDefault();
      requestCloseTab(focusedTabId, focusedTabBtn);
    }
  });

  newTabBtn.addEventListener('click', () => {
    if (editor?.isComposing()) {
      return;
    }
    createAndActivateBlankTab();
  });

  closeTabBtn.addEventListener('click', () => {
    requestCloseTab(tabsManager.activeTabId, closeTabBtn);
  });

  closeTabKeepBtn.addEventListener('click', () => {
    closeTabDialog.close();
  });

  closeTabDiscardBtn.addEventListener('click', () => {
    const targetId = pendingCloseTabId;
    pendingCloseTabId = null;
    restoreFocusOnCloseCancel = false;
    closeTabDialog.close();
    if (targetId) {
      performCloseTab(targetId);
      const nextBtn = tabList.querySelector<HTMLButtonElement>(
        `[data-tab-id="${tabsManager.activeTabId}"]`,
      );
      nextBtn?.focus();
    }
  });

  closeTabDialog.addEventListener('close', () => {
    const returnEl = pendingCloseReturnFocusEl;
    const shouldRestore = restoreFocusOnCloseCancel;
    pendingCloseReturnFocusEl = null;
    pendingCloseTabId = null;
    restoreFocusOnCloseCancel = false;
    if (shouldRestore) {
      if (returnEl && document.contains(returnEl)) {
        returnEl.focus();
      } else {
        closeTabBtn.focus();
      }
    }
  });

  insertSnippetBtn.addEventListener('click', () => {
    if (editor?.isComposing()) {
      return;
    }
    const snippet = findSnippetById(snippetSelect.value);
    if (snippet) {
      editor?.insertSnippetUndoable(snippet);
    }
  });

  openBtn.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });

  langSelect.addEventListener('change', () => {
    const next = langSelect.value === 'ja' ? 'ja' : 'en';
    locale = next;
    try {
      window.localStorage.setItem(STORAGE_LANG_KEY, next);
    } catch {
      // Ignore storage access restrictions.
    }
    applyLocale();
  });

  themeSelect.addEventListener('change', () => {
    const val = themeSelect.value;
    if (val === 'light' || val === 'dark' || val === 'high-contrast') {
      theme = val;
      try {
        window.localStorage.setItem(STORAGE_THEME_KEY, val);
      } catch {
        // Ignore storage access restrictions.
      }
      applyDocumentAttributes();
    }
  });

  encodingSelect.addEventListener('change', () => {
    if (isEncodingOverride(encodingSelect.value)) {
      encodingOverride = encodingSelect.value;
      const activeTab = getCurrentTab();
      if (activeTab.loadedFileBytes !== null && !activeTab.documentEditState.isModifiedSinceLoad) {
        void decodeAndCheckLoadedBytesForTab(activeTab.id, activeTab.loadedFileBytes);
      }
    }
  });

  indentSelect.addEventListener('change', () => {
    if (isIndentStyle(indentSelect.value)) {
      indentStyle = indentSelect.value;
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) {
      return;
    }
    await openXmlFile(file);
  });

  sampleBtn.addEventListener('click', () => {
    if (editor?.isComposing()) {
      return;
    }
    clearDebounce();
    clearOutlineDebounce();
    clearStatsDebounce();
    clearTreemapDebounce();
    analysisWorkerClient.cancel();
    statsWorkerClient.cancel();
    treemapWorkerClient.cancel();
    pendingStatsTabIds.delete(tabsManager.activeTabId);
    pendingTreemapTabIds.delete(tabsManager.activeTabId);
    const activeId = tabsManager.activeTabId;
    staleStatsTabIds.add(activeId);
    staleTreemapTabIds.add(activeId);
    const sampleXml = t('preview.sampleXml');
    const freshState = editor?.createEmptyState(sampleXml) ?? null;

    tabsManager = updateTab(tabsManager, activeId, (tab) => ({
      ...tab,
      filename: null,
      editorState: freshState,
      loadedFileBytes: null,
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
      editor?.setState(freshState);
    }
    clearXPathStatusForTab(activeId);
    renderTabBar();
    void runWorkerCheckForTab(activeId, sampleXml, { assumedEncoding: 'UTF-8' });
  });

  searchBtn.addEventListener('click', () => {
    editor?.openSearchPanel();
  });

  formatBtn.addEventListener('click', async () => {
    if (editor?.isComposing()) {
      return;
    }
    clearDebounce();
    saveActiveEditorSnapshot();
    const targetTabId = tabsManager.activeTabId;
    const targetTab = getCurrentTab();
    const sentText = editor?.getText() ?? '';

    if (utf8ByteLength(sentText) > MAX_PREVIEW_BYTES) {
      workerClient.cancel();
      clearOutlineDebounce();
      clearStatsDebounce();
      clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      pendingStatsTabIds.delete(targetTabId);
      staleStatsTabIds.delete(targetTabId);
      pendingTreemapTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        checkEpoch: tab.checkEpoch + 1,
        isProcessing: false,
        validationStatus: { kind: 'too-large', limitMb: 1 },
      }));
      outlineStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      statsStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      treemapStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      clearXPathStatusForTab(targetTabId);
      updateStatusViews();
      return;
    }

    let formatEpoch = 0;
    tabsManager = updateTab(tabsManager, targetTabId, (tab) => {
      formatEpoch = tab.checkEpoch + 1;
      return { ...tab, checkEpoch: formatEpoch };
    });

    const formatWasUnmodifiedFile =
      targetTab.loadedFileBytes !== null && !targetTab.documentEditState.isModifiedSinceLoad;
    const formatAssumedEncoding = targetTab.documentEditState.lastAssumedEncoding;
    const formatPreDiagnostics = targetTab.documentEditState.lastPreDiagnostics;
    setTabCheckingState(targetTabId);

    const formatOptions = resolveFormatWorkerOptions({
      indentStyle,
      hasLoadedFile: targetTab.loadedFileBytes !== null,
      isModifiedSinceLoad: targetTab.documentEditState.isModifiedSinceLoad,
      maxOutputChars: MAX_PREVIEW_BYTES,
      ...(formatAssumedEncoding !== undefined ? { assumedEncoding: formatAssumedEncoding } : {}),
    });

    const isStaleOrSwitched = (): boolean => {
      const latest = findTabById(tabsManager, targetTabId);
      return (
        !latest ||
        latest.id !== tabsManager.activeTabId ||
        shouldDiscardAsyncFormatResult({
          requestEpoch: formatEpoch,
          currentEpoch: latest.checkEpoch,
          sentText,
          currentText: editor?.getText() ?? '',
          isComposing: editor?.isComposing() ?? false,
        })
      );
    };

    let outcome;
    try {
      outcome = await workerClient.format(sentText, formatOptions);
    } catch (err: unknown) {
      if (isStaleOrSwitched()) {
        return;
      }
      const detail = err instanceof Error ? err.message : String(err);
      const errStatus: ValidationStatus = {
        kind: 'format-failed',
        reason: 'internal-error',
        detail,
        diagnostics: [],
      };
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: errStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, errStatus);
      statsStore.applyValidationStatus(targetTabId, errStatus);
      treemapStore.applyValidationStatus(targetTabId, errStatus);
      staleStatsTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      updateStatusViews();
      return;
    }

    if (outcome.status === 'cancelled' || isStaleOrSwitched()) {
      return;
    }

    if (outcome.status === 'timeout') {
      const timeoutStatus: ValidationStatus = {
        kind: 'format-failed',
        reason: 'internal-error',
        detailKey: 'preview.workerTimeout',
        diagnostics: [],
      };
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: timeoutStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, timeoutStatus);
      statsStore.applyValidationStatus(targetTabId, timeoutStatus);
      treemapStore.applyValidationStatus(targetTabId, timeoutStatus);
      staleStatsTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      updateStatusViews();
      return;
    }

    if (outcome.status === 'error') {
      const errorStatus: ValidationStatus = {
        kind: 'format-failed',
        reason: 'internal-error',
        detail: outcome.message,
        diagnostics: [],
      };
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: errorStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, errorStatus);
      statsStore.applyValidationStatus(targetTabId, errorStatus);
      treemapStore.applyValidationStatus(targetTabId, errorStatus);
      staleStatsTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      updateStatusViews();
      return;
    }

    const formattedResult = enforceFormattedByteLimit(outcome.result, MAX_PREVIEW_BYTES);
    if (!formattedResult.ok) {
      const failureReason = classifyFormatFailure(formattedResult.diagnostics);
      let nextStatus: ValidationStatus;
      if (failureReason === 'invalid') {
        nextStatus = {
          kind: 'checked',
          formatRejected: true,
          result: {
            wellFormed: false,
            diagnostics: formattedResult.diagnostics,
            elementCount: formattedResult.elementCount,
            truncatedDiagnostics: formattedResult.truncatedDiagnostics,
            ...(formattedResult.rootElement !== undefined
              ? { rootElement: formattedResult.rootElement }
              : {}),
          },
        };
      } else {
        const rawDetail = formattedResult.diagnostics[0]?.params?.detail;
        const detail =
          typeof rawDetail === 'string' && rawDetail.length > 0 ? rawDetail : undefined;
        nextStatus = {
          kind: 'format-failed',
          reason: failureReason,
          ...(detail !== undefined ? { detail } : {}),
          diagnostics: formattedResult.diagnostics,
        };
      }
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: nextStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, nextStatus);
      statsStore.applyValidationStatus(targetTabId, nextStatus);
      treemapStore.applyValidationStatus(targetTabId, nextStatus);
      staleStatsTabIds.delete(targetTabId);
      staleTreemapTabIds.delete(targetTabId);
      updateStatusViews();
      return;
    }

    if (formattedResult.changed) {
      editor?.replaceUndoable(formattedResult.formatted);
      const updatedState = editor?.getState() ?? null;
      const updatedText = updatedState?.doc.toString() ?? formattedResult.formatted;
      tabsManager = updateTab(tabsManager, targetTabId, (tab) => ({
        ...tab,
        editorState: updatedState,
        documentEditState: transitionDocumentEditState(tab.documentEditState, {
          type: 'format-succeeded',
          changed: true,
        }),
      }));
      renderTabBar();
      scheduleXPathLookupForTab(targetTabId, 0);
      void runWorkerCheckForTab(targetTabId, updatedText);
    } else if (formatWasUnmodifiedFile) {
      void runWorkerCheckForTab(targetTabId, sentText, {
        ...(formatAssumedEncoding !== undefined ? { assumedEncoding: formatAssumedEncoding } : {}),
        preDiagnostics: formatPreDiagnostics,
      });
    } else {
      void runWorkerCheckForTab(targetTabId, sentText);
    }
  });

  checkBtn.addEventListener('click', () => {
    clearDebounce();
    saveActiveEditorSnapshot();
    const activeTab = getCurrentTab();
    const currentText = editor?.getText() ?? '';
    if (activeTab.loadedFileBytes !== null && !activeTab.documentEditState.isModifiedSinceLoad) {
      void runWorkerCheckForTab(activeTab.id, currentText, {
        ...(activeTab.documentEditState.lastAssumedEncoding !== undefined
          ? { assumedEncoding: activeTab.documentEditState.lastAssumedEncoding }
          : {}),
        preDiagnostics: activeTab.documentEditState.lastPreDiagnostics,
      });
    } else {
      void runWorkerCheckForTab(activeTab.id, currentText);
    }
  });

  let utf8BomChoice = false;

  const syncSaveBomControl = (): void => {
    const selectedEnc = isSaveEncoding(saveEncodingSelect.value)
      ? saveEncodingSelect.value
      : 'UTF-8';
    if (selectedEnc === 'UTF-8') {
      saveBomCheckbox.disabled = false;
      saveBomCheckbox.checked = utf8BomChoice;
      saveBomHint.hidden = true;
    } else {
      saveBomCheckbox.disabled = true;
      saveBomCheckbox.checked = true;
      saveBomHint.hidden = false;
    }
  };

  const syncSaveDeclarationPrompt = (): void => {
    const selectedEnc = isSaveEncoding(saveEncodingSelect.value)
      ? saveEncodingSelect.value
      : 'UTF-8';
    const currentText = editor?.getText() ?? '';
    const declCheck = inspectXmlDeclarationForSave(currentText, selectedEnc);
    activeSaveSelectedEncoding = selectedEnc;
    activeSaveDeclCheck = declCheck;
    if (declCheck.needsUpdate) {
      saveDeclBox.hidden = false;
      saveDeclCheckbox.checked = true;
      updateSaveDeclarationLocaleText();
    } else {
      saveDeclBox.hidden = true;
      saveDeclCheckbox.checked = false;
    }
  };

  saveBomCheckbox.addEventListener('change', () => {
    if (saveEncodingSelect.value === 'UTF-8') {
      utf8BomChoice = saveBomCheckbox.checked;
    }
  });

  saveEncodingSelect.addEventListener('change', () => {
    syncSaveBomControl();
    syncSaveDeclarationPrompt();
  });

  saveBtn.addEventListener('click', () => {
    saveActiveEditorSnapshot();
    const activeTab = getCurrentTab();
    const prefs = getDefaultSavePreferences(
      activeTab.loadedEncodingInfo,
      activeTab.loadedLineEnding,
    );
    saveFilenameInput.value = sanitizeDownloadFilename(activeTab.filename);
    saveEncodingSelect.value = prefs.encoding;
    utf8BomChoice = prefs.encoding === 'UTF-8' ? prefs.includeBom : false;
    saveEolSelect.value = prefs.lineEnding;

    activeSaveLegacyEncoding = prefs.legacySourceEncoding;
    if (activeSaveLegacyEncoding !== undefined) {
      saveLegacyNotice.hidden = false;
      saveLegacyNotice.textContent = t('save.legacyNotice', {
        encoding: activeSaveLegacyEncoding,
      });
    } else {
      saveLegacyNotice.hidden = true;
      saveLegacyNotice.textContent = '';
    }

    activeSaveLoneSurrogate = null;
    saveErrorBox.hidden = true;
    saveErrorBox.textContent = '';
    syncSaveBomControl();
    syncSaveDeclarationPrompt();

    if (!saveDialog.open) {
      saveDialog.showModal();
      saveFilenameInput.focus();
      saveFilenameInput.select();
    }
  });

  saveCancelBtn.addEventListener('click', () => {
    saveDialog.close();
  });

  saveDialog.addEventListener('close', () => {
    activeSaveLegacyEncoding = undefined;
    activeSaveDeclCheck = null;
    activeSaveLoneSurrogate = null;
    saveBtn.focus();
  });

  saveForm.addEventListener('submit', (event) => {
    event.preventDefault();
    activeSaveLoneSurrogate = null;
    saveErrorBox.hidden = true;
    saveErrorBox.textContent = '';

    const activeTab = getCurrentTab();
    const currentText = editor?.getText() ?? '';
    const chosenEncoding = isSaveEncoding(saveEncodingSelect.value)
      ? saveEncodingSelect.value
      : 'UTF-8';
    const chosenEol = isLineEnding(saveEolSelect.value) ? saveEolSelect.value : 'LF';
    const includeBom = chosenEncoding === 'UTF-8' ? saveBomCheckbox.checked : true;
    const updateDeclaration = !saveDeclBox.hidden && saveDeclCheckbox.checked;
    const filename = sanitizeDownloadFilename(saveFilenameInput.value);

    const prepared = prepareXmlSaveBytes(currentText, {
      encoding: chosenEncoding,
      includeBom,
      lineEnding: chosenEol,
      updateDeclaration,
    });

    if (!prepared.ok) {
      activeSaveLoneSurrogate = prepared.loneSurrogate;
      saveErrorBox.hidden = false;
      saveErrorBox.textContent = t('save.loneSurrogateError', {
        codeUnit: formatCodeUnitHex(prepared.loneSurrogate.codeUnit),
        line: prepared.loneSurrogate.line,
        column: prepared.loneSurrogate.column,
        offset: prepared.loneSurrogate.offset,
      });
      return;
    }

    triggerBlobDownload(prepared.bytes, filename);
    tabsManager = renameTabFilename(tabsManager, activeTab.id, filename);
    renderTabBar();
    saveDialog.close();
  });

  aboutBtn.addEventListener('click', () => {
    if (!aboutDialog.open) {
      aboutDialog.showModal();
    }
  });

  aboutCloseBtn.addEventListener('click', () => {
    aboutDialog.close();
  });

  aboutDialog.addEventListener('close', () => {
    aboutBtn.focus();
  });

  applyLocale();
}

mountApp();
