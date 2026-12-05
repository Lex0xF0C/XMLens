/** Well-formedness check pipeline: decode, check, and file open. */
import {
  detectXmlEncoding,
  normalizeXmlEncodingLabel,
  utf8ByteLengthOfString,
  type Diagnostic,
  type WellFormednessResult,
} from '@xmlens/core';
import {
  decodeXmlBytes,
  loadAndDecodeXmlFile,
  normalizeDecodedTextForEditor,
  type DecodeXmlResult,
} from '../decodeXml';
import { OUTLINE_DEBOUNCE_MS } from '../outline/outlineTreeModel';
import type { ProjectBinding } from '../project/projectContext';
import { STATS_DEBOUNCE_MS } from '../stats/statsModel';
import { findTabById, openTabForFile, updateTab } from '../tabsModel';
import { TREEMAP_DEBOUNCE_MS } from '../treemap/treemapModel';
import { transitionDocumentEditState, type ValidationStatus } from '../validationView';
import {
  MAX_EDITABLE_BYTES,
  MAX_EDITABLE_MB,
  MAX_FILE_BYTES,
  MAX_FILE_MB,
  policyForText,
} from './constants';
import type { AppActions, AppContext } from './context';

export function createCheckPipeline(
  ctx: AppContext,
): Pick<AppActions, 'runWorkerCheckForTab' | 'decodeAndCheckLoadedBytesForTab' | 'openXmlFile'> {
  const { state, actions } = ctx;
  const { workerClient, analysisWorkerClient, statsWorkerClient, treemapWorkerClient } =
    ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  const runWorkerCheckForTab = async (
    tabId: string,
    xmlText: string,
    checkOptions?: {
      readonly assumedEncoding?: string;
      readonly preDiagnostics?: readonly Diagnostic[];
    },
  ): Promise<void> => {
    // Huge-tier tabs hold no editor text; only streaming statistics apply (`ADR-0017`).
    if (findTabById(state.tabsManager, tabId)?.hugeFileBytes != null) {
      return;
    }
    let epoch = 0;
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => {
      epoch = tab.checkEpoch + 1;
      return { ...tab, checkEpoch: epoch };
    });

    const trimmed = xmlText.trim();
    if (!trimmed) {
      workerClient.cancel();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      state.pendingOutlineTabIds.delete(tabId);
      state.pendingStatsTabIds.delete(tabId);
      state.staleStatsTabIds.delete(tabId);
      state.pendingTreemapTabIds.delete(tabId);
      state.staleTreemapTabIds.delete(tabId);
      state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: { kind: 'empty' },
      }));
      outlineStore.applyValidationStatus(tabId, { kind: 'empty' });
      statsStore.applyValidationStatus(tabId, { kind: 'empty' });
      treemapStore.applyValidationStatus(tabId, { kind: 'empty' });
      if (tabId === state.tabsManager.activeTabId) {
        actions.updateStatusViews();
      }
      return;
    }

    const policy = policyForText(xmlText);
    if (policy.tier === 'huge' || policy.tier === 'refused') {
      workerClient.cancel();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      state.pendingOutlineTabIds.delete(tabId);
      state.pendingStatsTabIds.delete(tabId);
      state.staleStatsTabIds.delete(tabId);
      state.pendingTreemapTabIds.delete(tabId);
      state.staleTreemapTabIds.delete(tabId);
      state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: { kind: 'too-large', limitMb: MAX_EDITABLE_MB },
      }));
      outlineStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: MAX_EDITABLE_MB });
      statsStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: MAX_EDITABLE_MB });
      treemapStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: MAX_EDITABLE_MB });
      if (tabId === state.tabsManager.activeTabId) {
        actions.updateStatusViews();
      }
      return;
    }

    actions.setTabCheckingState(tabId);
    const workerOptions =
      checkOptions?.assumedEncoding !== undefined
        ? { assumedEncoding: checkOptions.assumedEncoding }
        : undefined;
    const outcome = await workerClient.check(
      xmlText,
      workerOptions,
      policy.timeoutMs !== undefined ? { timeoutMs: policy.timeoutMs } : undefined,
    );
    const latestTab = findTabById(state.tabsManager, tabId);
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

    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      isProcessing: false,
      validationStatus: nextValidationStatus,
    }));

    if (tabId === state.tabsManager.activeTabId) {
      actions.updateStatusViews();
    }

    if (nextValidationStatus.kind === 'checked' && nextValidationStatus.result.wellFormed) {
      actions.scheduleOutlineBuildForTab(tabId, xmlText, OUTLINE_DEBOUNCE_MS);
      if (outlineStore.activeSideTab.value === 'stats' && tabId === state.tabsManager.activeTabId) {
        actions.scheduleStatsBuildForTab(tabId, xmlText, STATS_DEBOUNCE_MS);
      } else {
        actions.clearStatsDebounce();
        statsWorkerClient.cancel();
        state.staleStatsTabIds.add(tabId);
      }
      if (
        outlineStore.activeSideTab.value === 'treemap' &&
        tabId === state.tabsManager.activeTabId
      ) {
        actions.scheduleTreemapBuildForTab(tabId, xmlText, TREEMAP_DEBOUNCE_MS);
      } else {
        actions.clearTreemapDebounce();
        treemapWorkerClient.cancel();
        state.staleTreemapTabIds.add(tabId);
      }
    } else {
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      state.pendingOutlineTabIds.delete(tabId);
      state.pendingStatsTabIds.delete(tabId);
      state.staleStatsTabIds.delete(tabId);
      state.pendingTreemapTabIds.delete(tabId);
      state.staleTreemapTabIds.delete(tabId);
      outlineStore.applyValidationStatus(tabId, nextValidationStatus);
      statsStore.applyValidationStatus(tabId, nextValidationStatus);
      treemapStore.applyValidationStatus(tabId, nextValidationStatus);
    }
  };

  /** A file above the hard cap (`ADR-0017`) is refused: the tab is reset to an empty document. */
  const applyTooLargeFileForTab = (tabId: string): void => {
    if (tabId === state.tabsManager.activeTabId) {
      workerClient.cancel();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
    }
    state.pendingOutlineTabIds.delete(tabId);
    state.pendingStatsTabIds.delete(tabId);
    state.staleStatsTabIds.delete(tabId);
    state.pendingTreemapTabIds.delete(tabId);
    state.staleTreemapTabIds.delete(tabId);
    const emptyState = state.editor?.createEmptyState('') ?? null;
    const status: ValidationStatus = { kind: 'too-large', limitMb: MAX_FILE_MB };
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      editorState: emptyState,
      checkEpoch: tab.checkEpoch + 1,
      loadedFileBytes: null,
      hugeFileBytes: null,
      loadedLineEnding: 'LF',
      loadedEncodingInfo: null,
      isProcessing: false,
      documentEditState: transitionDocumentEditState(tab.documentEditState, {
        type: 'sample-loaded',
      }),
      validationStatus: status,
    }));
    outlineStore.applyValidationStatus(tabId, status);
    statsStore.applyValidationStatus(tabId, status);
    treemapStore.applyValidationStatus(tabId, status);
    if (tabId === state.tabsManager.activeTabId && emptyState) {
      state.editor?.setState(emptyState);
    }
    actions.clearXPathStatusForTab(tabId);
    if (tabId === state.tabsManager.activeTabId) {
      actions.updateStatusViews();
      actions.renderTabBar();
    }
  };

  /**
   * Switches a tab to the Huge tier (`ADR-0017`): read-only empty editor, raw bytes retained, and
   * only streaming statistics available. Outline, Treemap, XPath, Format, Save, and validation
   * are unavailable because they need the whole text in memory.
   */
  const applyHugeFileForTab = (tabId: string, bytes: Uint8Array): void => {
    if (!findTabById(state.tabsManager, tabId)) {
      return;
    }
    actions.clearXsdResultForTab(tabId);
    actions.clearDtdResultForTab(tabId);
    actions.clearSchematronResultForTab(tabId);
    if (tabId === state.tabsManager.activeTabId) {
      workerClient.cancel();
      actions.clearDebounce();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
    }
    state.pendingOutlineTabIds.delete(tabId);
    state.pendingStatsTabIds.delete(tabId);
    state.pendingTreemapTabIds.delete(tabId);
    state.staleTreemapTabIds.delete(tabId);
    state.pendingRecheckTabIds.delete(tabId);

    const detection = detectXmlEncoding(bytes);
    const overridden = state.encodingOverride !== 'auto';
    const encoding = overridden
      ? normalizeXmlEncodingLabel(state.encodingOverride)
      : detection.encoding;
    const readOnlyState = state.editor?.createEmptyState('', { readOnly: true }) ?? null;
    const status: ValidationStatus =
      !overridden && !detection.supported
        ? {
            kind: 'decode-error',
            failureReason: 'unsupported',
            encoding: detection.encoding,
            diagnostics: detection.diagnostics,
          }
        : { kind: 'huge', sizeBytes: bytes.byteLength, limitMb: MAX_EDITABLE_MB };
    const isHuge = status.kind === 'huge';
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      editorState: readOnlyState,
      checkEpoch: tab.checkEpoch + 1,
      isProcessing: false,
      loadedFileBytes: bytes,
      hugeFileBytes: isHuge ? bytes.byteLength : null,
      loadedLineEnding: 'LF',
      loadedEncodingInfo: { encoding, hasBom: detection.bomLength > 0 },
      documentEditState: transitionDocumentEditState(tab.documentEditState, {
        type: 'sample-loaded',
      }),
      validationStatus: status,
    }));
    outlineStore.applyValidationStatus(tabId, status, { resetExpanded: true });
    statsStore.applyValidationStatus(tabId, { kind: 'empty' });
    statsStore.applyValidationStatus(tabId, status);
    treemapStore.applyValidationStatus(tabId, status);
    if (isHuge) {
      state.staleStatsTabIds.add(tabId);
    } else {
      state.staleStatsTabIds.delete(tabId);
    }
    if (tabId === state.tabsManager.activeTabId) {
      if (readOnlyState) {
        state.editor?.setState(readOnlyState);
      }
      actions.clearXPathStatusForTab(tabId);
      actions.updateStatusViews();
      actions.renderTabBar();
      if (isHuge && outlineStore.activeSideTab.value === 'stats') {
        actions.scheduleStatsBuildForTab(tabId, '', 0);
      }
    }
  };

  const applyDecodedBytesResultForTab = async (
    tabId: string,
    decoded: DecodeXmlResult,
    bytes: Uint8Array,
  ): Promise<void> => {
    if (state.editor?.isComposing() || !findTabById(state.tabsManager, tabId)) {
      return;
    }
    actions.clearXsdResultForTab(tabId);
    actions.clearDtdResultForTab(tabId);
    actions.clearSchematronResultForTab(tabId);
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      hugeFileBytes: null,
    }));

    if (!decoded.ok) {
      workerClient.cancel();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      state.pendingOutlineTabIds.delete(tabId);
      state.pendingStatsTabIds.delete(tabId);
      state.staleStatsTabIds.delete(tabId);
      state.pendingTreemapTabIds.delete(tabId);
      state.staleTreemapTabIds.delete(tabId);
      const emptyState = state.editor?.createEmptyState('') ?? null;
      const decodeErrorStatus: ValidationStatus = {
        kind: 'decode-error',
        failureReason: decoded.failureReason,
        encoding: decoded.encoding,
        diagnostics: decoded.diagnostics,
      };
      state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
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
      if (tabId === state.tabsManager.activeTabId && emptyState) {
        state.editor?.setState(emptyState);
      }
      actions.clearXPathStatusForTab(tabId);
      if (tabId === state.tabsManager.activeTabId) {
        actions.updateStatusViews();
        actions.renderTabBar();
      }
      return;
    }

    // Detect dominant line ending before normalizing CRLF/CR to LF so tab EditorState, size checks,
    // worker diagnostic offsets, and CodeMirror doc share identical LF coordinates.
    const normalizedEditor = normalizeDecodedTextForEditor(decoded.text);
    if (utf8ByteLengthOfString(normalizedEditor.text) > MAX_EDITABLE_BYTES) {
      applyHugeFileForTab(tabId, bytes);
      return;
    }

    const loadedState = state.editor?.createEmptyState(normalizedEditor.text) ?? null;
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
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
    if (tabId === state.tabsManager.activeTabId && loadedState) {
      state.editor?.setState(loadedState);
    }
    actions.clearXPathStatusForTab(tabId);
    actions.clearOutlineDebounce();
    actions.clearStatsDebounce();
    actions.clearTreemapDebounce();
    analysisWorkerClient.cancel();
    statsWorkerClient.cancel();
    treemapWorkerClient.cancel();
    state.pendingStatsTabIds.delete(tabId);
    state.staleStatsTabIds.add(tabId);
    state.pendingTreemapTabIds.delete(tabId);
    state.staleTreemapTabIds.add(tabId);
    outlineStore.applyValidationStatus(tabId, { kind: 'empty' }, { resetExpanded: true });
    statsStore.applyValidationStatus(tabId, { kind: 'empty' });
    treemapStore.applyValidationStatus(tabId, { kind: 'empty' });
    if (tabId === state.tabsManager.activeTabId) {
      actions.renderTabBar();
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
    if (state.editor?.isComposing()) {
      return;
    }
    actions.clearDebounce();
    if (bytes.byteLength > MAX_FILE_BYTES) {
      applyTooLargeFileForTab(tabId);
      return;
    }
    if (bytes.byteLength > MAX_EDITABLE_BYTES) {
      applyHugeFileForTab(tabId, bytes);
      return;
    }
    const decoded = decodeXmlBytes(bytes, state.encodingOverride);
    await applyDecodedBytesResultForTab(tabId, decoded, bytes);
  };

  const openXmlFile = async (file: File, binding?: ProjectBinding): Promise<void> => {
    actions.saveActiveEditorSnapshot();
    const prevActiveId = state.tabsManager.activeTabId;
    const activeTextEmpty = (state.editor?.getText().length ?? 0) === 0;
    const opened = openTabForFile(state.tabsManager, file.name, {
      activeTabTextEmpty: activeTextEmpty,
    });
    state.tabsManager = opened.manager;
    const targetTabId = opened.targetTabId;
    if (binding) {
      state.projectBindings.set(targetTabId, binding);
    } else {
      state.projectBindings.delete(targetTabId);
    }

    if (targetTabId !== prevActiveId) {
      actions.suspendPendingTimersForTab(prevActiveId);
      outlineStore.setActiveDocTab(targetTabId);
      statsStore.setActiveDocTab(targetTabId);
      treemapStore.setActiveDocTab(targetTabId);
      if (state.editor) {
        const emptyState = state.editor.createEmptyState('');
        state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
          ...tab,
          editorState: emptyState,
        }));
        state.editor.setState(emptyState);
      }
    } else {
      actions.clearDebounce();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
    }

    let fileEpoch = 0;
    state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => {
      fileEpoch = tab.checkEpoch + 1;
      return { ...tab, checkEpoch: fileEpoch };
    });
    actions.renderTabBar();
    actions.updateStatusViews();

    const outcome = await loadAndDecodeXmlFile(
      file,
      { maxEditableBytes: MAX_EDITABLE_BYTES, maxFileBytes: MAX_FILE_BYTES },
      state.encodingOverride,
    );
    const latestTab = findTabById(state.tabsManager, targetTabId);
    if (!latestTab || latestTab.checkEpoch !== fileEpoch || state.editor?.isComposing()) {
      return;
    }

    if (outcome.status === 'too-large') {
      applyTooLargeFileForTab(targetTabId);
      return;
    }

    if (outcome.status === 'huge') {
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        filename: file.name,
      }));
      applyHugeFileForTab(targetTabId, outcome.bytes);
      return;
    }

    if (outcome.status === 'read-error') {
      if (targetTabId === state.tabsManager.activeTabId) {
        workerClient.cancel();
        actions.clearOutlineDebounce();
        actions.clearStatsDebounce();
        actions.clearTreemapDebounce();
        analysisWorkerClient.cancel();
        statsWorkerClient.cancel();
        treemapWorkerClient.cancel();
      }
      state.pendingOutlineTabIds.delete(targetTabId);
      state.pendingStatsTabIds.delete(targetTabId);
      state.staleStatsTabIds.delete(targetTabId);
      state.pendingTreemapTabIds.delete(targetTabId);
      state.staleTreemapTabIds.delete(targetTabId);
      const emptyState = state.editor?.createEmptyState('') ?? null;
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        editorState: emptyState,
        loadedFileBytes: null,
        hugeFileBytes: null,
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
      if (targetTabId === state.tabsManager.activeTabId && emptyState) {
        state.editor?.setState(emptyState);
      }
      actions.clearXPathStatusForTab(targetTabId);
      if (targetTabId === state.tabsManager.activeTabId) {
        actions.updateStatusViews();
        actions.renderTabBar();
      }
      return;
    }

    state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
      ...tab,
      loadedFileBytes: outcome.bytes,
      filename: file.name,
    }));
    await applyDecodedBytesResultForTab(targetTabId, outcome.decoded, outcome.bytes);
  };
  return {
    runWorkerCheckForTab,
    decodeAndCheckLoadedBytesForTab,
    openXmlFile,
  };
}
