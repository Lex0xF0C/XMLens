import {
  formatMessage,
  type Diagnostic,
  type IndentStyle,
  type LocaleCode,
  type LoneSurrogateLocation,
  type SaveEncoding,
  type XmlDeclarationSaveCheck,
} from '@xmlens/core';
import {
  createAnalysisWorkerClient,
  createDtdWorkerClient,
  createSchematronWorkerClient,
  createWellFormednessWorkerClient,
  createXPathWorkerClient,
  createDiffWorkerClient,
  createZipWorkerClient,
  createXsdWorkerClient,
  createXsltWorkerClient,
} from '@xmlens/workers';
import type { EncodingOverride } from '../decodeXml';
import type { XmlEditor, XmlEditorState } from '../editor/xmlEditor';
import { createOutlineStore } from '../outline/outlineStore';
import { createStatsStore } from '../stats/statsStore';
import {
  createInitialTabsManager,
  type DocumentTabState,
  type TabsManagerState,
} from '../tabsModel';
import type { ProjectBinding, ProjectContext } from '../project/projectContext';
import { createTreemapStore } from '../treemap/treemapStore';
import type { ValidationMessageKey } from '../validationView';
import { CATALOGS } from './catalogs';
import { detectInitialLocale, detectInitialTheme, type ThemeMode } from './prefs';
import { buildWorkbenchDom, type WorkbenchDom } from './workbenchDom';
import type { DtdTabResult, SelectedDtdFile } from '../dtd/dtdSummary';
import type { SchematronTabResult, SelectedSchematronFile } from '../schematron/schematronSummary';
import type { XsdTabResult } from './xsdValidation';

/**
 * Mutable application state shared by the controller modules in this folder.
 * UI state lives here (app package only); engines never see it.
 */
export interface AppState {
  locale: LocaleCode;
  theme: ThemeMode;
  encodingOverride: EncodingOverride;
  indentStyle: IndentStyle;
  tabsManager: TabsManagerState<XmlEditorState>;
  editor: XmlEditor | null;

  readonly pendingRecheckTabIds: Set<string>;
  readonly pendingOutlineTabIds: Set<string>;
  readonly pendingStatsTabIds: Set<string>;
  readonly staleStatsTabIds: Set<string>;
  readonly pendingTreemapTabIds: Set<string>;
  readonly staleTreemapTabIds: Set<string>;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  xpathDebounceTimer: ReturnType<typeof setTimeout> | null;
  outlineDebounceTimer: ReturnType<typeof setTimeout> | null;
  statsDebounceTimer: ReturnType<typeof setTimeout> | null;
  treemapDebounceTimer: ReturnType<typeof setTimeout> | null;

  activeSaveLegacyEncoding: string | undefined;
  activeSaveDeclCheck: XmlDeclarationSaveCheck | null;
  activeSaveSelectedEncoding: SaveEncoding;
  activeSaveLoneSurrogate: LoneSurrogateLocation | null;

  /** Schema files picked in the XSD dialog (kept in memory for the session only). */
  readonly xsdFiles: Map<string, Uint8Array>;
  xsdRootPath: string | null;
  /** Where the XSD dialog takes schemas from: picked files or the current Project. */
  xsdSource: 'files' | 'project';
  /** Project path of the chosen root schema, or `null` to detect it from the document. */
  xsdProjectRoot: string | null;
  /** Last XSD run per tab; cleared when the tab's text is edited. */
  readonly xsdResults: Map<string, XsdTabResult>;
  readonly xsdRunSeq: Map<string, number>;
  /** Single .dtd file picked in the DTD dialog (kept in memory for the session only). */
  dtdFile: SelectedDtdFile | null;
  /** Where the DTD dialog takes the DTD from: a picked file or the current Project. */
  dtdSource: 'files' | 'project';
  /** Project path of the chosen `.dtd` file, or `null` when none is selected/available. */
  dtdProjectPath: string | null;
  /** Last DTD run per tab; cleared when the tab's text is edited. */
  readonly dtdResults: Map<string, DtdTabResult>;
  readonly dtdRunSeq: Map<string, number>;
  /** Schematron schema picked in the Schematron dialog (kept in memory for the session only). */
  schematronFile: SelectedSchematronFile | null;
  schematronSource: 'files' | 'project';
  schematronProjectPath: string | null;
  /** Selected phase ID: `''` for the schema default, `'#ALL'`, or a declared phase. */
  schematronPhase: string;
  /** Last Schematron run per tab; cleared when the tab's text is edited. */
  readonly schematronResults: Map<string, SchematronTabResult>;
  readonly schematronRunSeq: Map<string, number>;
  /** Files picked in the XSLT dialog (stylesheet, includes, data), kept in memory for the session. */
  readonly xsltFiles: Map<string, Uint8Array>;
  xsltRootPath: string | null;
  xsltSource: 'files' | 'project';
  xsltProjectPath: string | null;
  /** Tabs opened from or saved into a Project file, by tab id. */
  readonly projectBindings: Map<string, ProjectBinding>;
  /**
   * Global element last looked at in the schema explorer, diagram, or reference. The other schema
   * views start from it when it exists in the schema they open.
   */
  schemaFocus: string | undefined;

  pendingCloseTabId: string | null;
  pendingCloseReturnFocusEl: HTMLElement | null;
  pendingCloseTabName: string;
  restoreFocusOnCloseCancel: boolean;
}

/**
 * Cross-module function table. Each controller module returns the slice it owns
 * (see `Pick<AppActions, ...>` in its factory) and `createApp` merges them, so modules call each
 * other through `actions.*` without circular imports.
 */
export interface AppActions {
  // view.ts
  applyDocumentAttributes(): void;
  getCurrentTab(): DocumentTabState<XmlEditorState>;
  saveActiveEditorSnapshot(): void;
  updateXPathStatusView(): void;
  clearXPathStatusForTab(tabId: string): void;
  updateStatusViews(): void;
  setTabCheckingState(tabId: string): void;
  renderTabBar(): void;
  updateCloseTabDialogLocaleText(): void;
  updateSaveDynamicLocaleText(): void;
  updateSaveDeclarationLocaleText(): void;
  applyLocale(): void;
  // analysisScheduling.ts
  clearDebounce(): void;
  clearXPathDebounce(): void;
  clearOutlineDebounce(): void;
  clearStatsDebounce(): void;
  clearTreemapDebounce(): void;
  scheduleXPathLookupForTab(tabId: string, delayMs?: number): void;
  scheduleOutlineBuildForTab(tabId: string, xmlText: string, delayMs?: number): void;
  scheduleStatsBuildForTab(tabId: string, xmlText: string, delayMs?: number): void;
  scheduleTreemapBuildForTab(tabId: string, xmlText: string, delayMs?: number): void;
  suspendPendingTimersForTab(tabId: string): void;
  // bindExplorer.ts
  applyExplorerLocale(): void;
  /** Resolves the selected Project (opening storage on first use), or `null` when there is none. */
  loadProjectContext(): Promise<ProjectContext | null>;
  /** Applies a manifest change through the explorer (version-checked); `false` on failure. */
  updateProjectManifest(
    change: (m: ProjectContext['manifest']) => ProjectContext['manifest'],
  ): Promise<boolean>;
  /** Re-reads the Project's file list and manifest after files changed outside the explorer. */
  refreshProject(): Promise<void>;
  /** Opens (or switches to) a Project file in an editor tab; `false` when it cannot be read. */
  openProjectFile(path: string): Promise<boolean>;
  // saveProject.ts
  applySaveProjectLocale(): void;
  prepareSaveProjectField(): void;
  saveToProject(bytes: Uint8Array, rawPath: string): Promise<boolean>;
  // bindXPath.ts
  applyXPathLocale(): void;
  // checkPipeline.ts
  runWorkerCheckForTab(
    tabId: string,
    xmlText: string,
    checkOptions?: {
      readonly assumedEncoding?: string;
      readonly preDiagnostics?: readonly Diagnostic[];
    },
  ): Promise<void>;
  decodeAndCheckLoadedBytesForTab(tabId: string, bytes: Uint8Array): Promise<void>;
  openXmlFile(file: File, binding?: ProjectBinding): Promise<void>;
  // xsdValidation.ts
  applyXsdLocale(): void;
  clearXsdResultForTab(tabId: string): void;
  runXsdValidation(run?: { readonly rootPath: string }): Promise<boolean>;
  enableXsdCompletion(): Promise<boolean>;
  disableXsdCompletion(): void;
  // dtdValidation.ts
  applyDtdLocale(): void;
  clearDtdResultForTab(tabId: string): void;
  runDtdValidation(): Promise<boolean>;
  // schematronValidation.ts
  applySchematronLocale(): void;
  clearSchematronResultForTab(tabId: string): void;
  runSchematronValidation(run?: {
    readonly schemaPath: string;
    readonly phase: string;
  }): Promise<boolean>;
  // diffDialog.ts
  applyDiffLocale(): void;
  // diagramDialog.ts
  applyDiagramLocale(): void;
  // schema explorer dialog (explorerDialog.ts)
  applySchemaExplorerLocale(): void;
  // schemaRefDialog.ts
  applySchemaRefLocale(): void;
  // projectSearch.ts
  applyProjectSearchLocale(): void;
  // xsltTransform.ts
  applyXsltLocale(): void;
  /** A `run` argument (used by scenarios) forces the Project source with that stylesheet. */
  runXsltTransform(run?: {
    readonly stylesheetPath: string;
    readonly params: Readonly<Record<string, string>>;
  }): Promise<boolean>;
  // tabActions.ts
  switchToTab(targetTabId: string): void;
  createAndActivateBlankTab(): void;
  performCloseTab(targetTabId: string): void;
  requestCloseTab(targetTabId: string, returnFocusEl?: HTMLElement | null): void;
  // braceglassHandoff.ts
  applyBraceglassLocale(): void;
}

export interface AppClients {
  readonly workerClient: ReturnType<typeof createWellFormednessWorkerClient>;
  readonly xpathWorkerClient: ReturnType<typeof createXPathWorkerClient>;
  readonly analysisWorkerClient: ReturnType<typeof createAnalysisWorkerClient>;
  readonly statsWorkerClient: ReturnType<typeof createAnalysisWorkerClient>;
  readonly treemapWorkerClient: ReturnType<typeof createAnalysisWorkerClient>;
  readonly xsdWorkerClient: ReturnType<typeof createXsdWorkerClient>;
  readonly dtdWorkerClient: ReturnType<typeof createDtdWorkerClient>;
  readonly schematronWorkerClient: ReturnType<typeof createSchematronWorkerClient>;
  readonly xsltWorkerClient: ReturnType<typeof createXsltWorkerClient>;
  readonly diffWorkerClient: ReturnType<typeof createDiffWorkerClient>;
  readonly zipWorkerClient: ReturnType<typeof createZipWorkerClient>;
}

export interface AppStores {
  readonly outlineStore: ReturnType<typeof createOutlineStore>;
  readonly statsStore: ReturnType<typeof createStatsStore>;
  readonly treemapStore: ReturnType<typeof createTreemapStore>;
}

export interface AppContext {
  readonly state: AppState;
  readonly dom: WorkbenchDom;
  readonly clients: AppClients;
  readonly stores: AppStores;
  readonly actions: AppActions;
  t(key: ValidationMessageKey, params?: Readonly<Record<string, string | number>>): string;
  severityLabel(severity: Diagnostic['severity']): string;
}

/** Creates state, worker clients, stores, and the workbench DOM (not yet attached to the page). */
export function createAppContext(): AppContext {
  const state: AppState = {
    locale: detectInitialLocale(),
    theme: detectInitialTheme(),
    encodingOverride: 'auto',
    indentStyle: 'spaces-2',
    tabsManager: createInitialTabsManager<XmlEditorState>(),
    editor: null,
    pendingRecheckTabIds: new Set(),
    pendingOutlineTabIds: new Set(),
    pendingStatsTabIds: new Set(),
    staleStatsTabIds: new Set(),
    pendingTreemapTabIds: new Set(),
    staleTreemapTabIds: new Set(),
    debounceTimer: null,
    xpathDebounceTimer: null,
    outlineDebounceTimer: null,
    statsDebounceTimer: null,
    treemapDebounceTimer: null,
    activeSaveLegacyEncoding: undefined,
    activeSaveDeclCheck: null,
    activeSaveSelectedEncoding: 'UTF-8',
    activeSaveLoneSurrogate: null,
    xsdFiles: new Map(),
    xsdRootPath: null,
    xsdSource: 'files',
    xsdProjectRoot: null,
    xsdResults: new Map(),
    xsdRunSeq: new Map(),
    dtdFile: null,
    dtdSource: 'files',
    dtdProjectPath: null,
    dtdResults: new Map(),
    dtdRunSeq: new Map(),
    schematronFile: null,
    schematronSource: 'files',
    schematronProjectPath: null,
    schematronPhase: '',
    schematronResults: new Map(),
    schematronRunSeq: new Map(),
    xsltFiles: new Map(),
    xsltRootPath: null,
    xsltSource: 'files',
    xsltProjectPath: null,
    projectBindings: new Map(),
    schemaFocus: undefined,
    pendingCloseTabId: null,
    pendingCloseReturnFocusEl: null,
    pendingCloseTabName: '',
    restoreFocusOnCloseCancel: false,
  };

  const spawnXmlWorker = (): Worker =>
    new Worker(new URL('../../../workers/src/xmlWorker.ts', import.meta.url), { type: 'module' });
  const clients: AppClients = {
    workerClient: createWellFormednessWorkerClient(spawnXmlWorker),
    xpathWorkerClient: createXPathWorkerClient(spawnXmlWorker),
    analysisWorkerClient: createAnalysisWorkerClient(spawnXmlWorker),
    statsWorkerClient: createAnalysisWorkerClient(spawnXmlWorker),
    treemapWorkerClient: createAnalysisWorkerClient(spawnXmlWorker),
    // One short-lived worker per run; libxml2-wasm is only loaded inside it (ADR-0018).
    xsdWorkerClient: createXsdWorkerClient(
      () =>
        new Worker(new URL('../../../workers/src/xsdWorker.ts', import.meta.url), {
          type: 'module',
        }),
    ),
    // One short-lived worker per run; libxml2-wasm is only loaded inside it.
    dtdWorkerClient: createDtdWorkerClient(
      () =>
        new Worker(new URL('../../../workers/src/dtdWorker.ts', import.meta.url), {
          type: 'module',
        }),
    ),
    // One short-lived worker per run; the pure-TypeScript interpreter is only loaded inside it.
    schematronWorkerClient: createSchematronWorkerClient(
      () =>
        new Worker(new URL('../../../workers/src/schematronWorker.ts', import.meta.url), {
          type: 'module',
        }),
    ),
    // One short-lived worker per comparison (pure TypeScript, from @xmlens/core).
    diffWorkerClient: createDiffWorkerClient(
      () =>
        new Worker(new URL('../../../workers/src/diffWorker.ts', import.meta.url), {
          type: 'module',
        }),
    ),
    // One short-lived worker per ZIP import/export (hardened reader, ADR-0022).
    zipWorkerClient: createZipWorkerClient(
      () =>
        new Worker(new URL('../../../workers/src/zipWorker.ts', import.meta.url), {
          type: 'module',
        }),
    ),
    // One short-lived worker per run; the libxslt WASM is only loaded inside it (ADR-0019).
    xsltWorkerClient: createXsltWorkerClient(
      () =>
        new Worker(new URL('../../../workers/src/xsltWorker.ts', import.meta.url), {
          type: 'module',
        }),
    ),
  };
  const storeInit = { initialTabId: state.tabsManager.activeTabId, initialLocale: state.locale };
  const stores: AppStores = {
    outlineStore: createOutlineStore(storeInit),
    statsStore: createStatsStore(storeInit),
    treemapStore: createTreemapStore(storeInit),
  };

  const t: AppContext['t'] = (key, params) =>
    formatMessage(CATALOGS[state.locale], CATALOGS.en, key, params);
  const severityLabel: AppContext['severityLabel'] = (severity) => {
    if (severity === 'error') {
      return t('severity.error');
    }
    if (severity === 'warning') {
      return t('severity.warning');
    }
    return t('severity.info');
  };

  return {
    state,
    dom: buildWorkbenchDom({
      locale: state.locale,
      theme: state.theme,
      encodingOverride: state.encodingOverride,
      indentStyle: state.indentStyle,
    }),
    clients,
    stores,
    // Filled by createApp() before any handler can run.
    actions: {} as AppActions,
    t,
    severityLabel,
  };
}
