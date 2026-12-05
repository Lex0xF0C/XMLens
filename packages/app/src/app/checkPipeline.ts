/** Well-formedness check pipeline: decode, check, and file open. */
import { type Diagnostic, type WellFormednessResult } from '@xmlens/core';
import {
  decodeXmlBytes,
  loadAndDecodeXmlFile,
  normalizeDecodedTextForEditor,
  type DecodeXmlResult,
  utf8ByteLength,
} from '../decodeXml';
import { OUTLINE_DEBOUNCE_MS } from '../outline/outlineTreeModel';
import type { ProjectBinding } from '../project/projectContext';
import { STATS_DEBOUNCE_MS } from '../stats/statsModel';
import { findTabById, openTabForFile, updateTab } from '../tabsModel';
import { TREEMAP_DEBOUNCE_MS } from '../treemap/treemapModel';
import { transitionDocumentEditState, type ValidationStatus } from '../validationView';
import { MAX_PREVIEW_BYTES } from './constants';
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

    if (utf8ByteLength(xmlText) > MAX_PREVIEW_BYTES) {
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
        validationStatus: { kind: 'too-large', limitMb: 1 },
      }));
      outlineStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      statsStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
      treemapStore.applyValidationStatus(tabId, { kind: 'too-large', limitMb: 1 });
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
    const outcome = await workerClient.check(xmlText, workerOptions);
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

  const applyDecodedBytesResultForTab = async (
    tabId: string,
    decoded: DecodeXmlResult,
  ): Promise<void> => {
    if (state.editor?.isComposing() || !findTabById(state.tabsManager, tabId)) {
      return;
    }
    actions.clearXsdResultForTab(tabId);
    actions.clearDtdResultForTab(tabId);
    actions.clearSchematronResultForTab(tabId);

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
    if (utf8ByteLength(normalizedEditor.text) > MAX_PREVIEW_BYTES) {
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
      state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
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
    const decoded = decodeXmlBytes(bytes, state.encodingOverride);
    await applyDecodedBytesResultForTab(tabId, decoded);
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

    const outcome = await loadAndDecodeXmlFile(file, MAX_PREVIEW_BYTES, state.encodingOverride);
    const latestTab = findTabById(state.tabsManager, targetTabId);
    if (!latestTab || latestTab.checkEpoch !== fileEpoch || state.editor?.isComposing()) {
      return;
    }

    if (outcome.status === 'too-large') {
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
    await applyDecodedBytesResultForTab(targetTabId, outcome.decoded);
  };
  return {
    runWorkerCheckForTab,
    decodeAndCheckLoadedBytesForTab,
    openXmlFile,
  };
}
