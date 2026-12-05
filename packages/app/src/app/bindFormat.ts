/** Format button handler. */
import {
  classifyFormatFailure,
  enforceFormattedByteLimit,
  resolveFormatWorkerOptions,
  shouldDiscardAsyncFormatResult,
  utf8ByteLength,
} from '../decodeXml';
import { findTabById, updateTab } from '../tabsModel';
import { transitionDocumentEditState, type ValidationStatus } from '../validationView';
import { MAX_PREVIEW_BYTES } from './constants';
import type { AppContext } from './context';

export function bindFormat(ctx: AppContext): void {
  const { state, actions } = ctx;
  const { formatBtn } = ctx.dom;
  const { workerClient, analysisWorkerClient, statsWorkerClient, treemapWorkerClient } =
    ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  formatBtn.addEventListener('click', async () => {
    if (state.editor?.isComposing()) {
      return;
    }
    actions.clearDebounce();
    actions.saveActiveEditorSnapshot();
    const targetTabId = state.tabsManager.activeTabId;
    const targetTab = actions.getCurrentTab();
    const sentText = state.editor?.getText() ?? '';

    if (utf8ByteLength(sentText) > MAX_PREVIEW_BYTES) {
      workerClient.cancel();
      actions.clearOutlineDebounce();
      actions.clearStatsDebounce();
      actions.clearTreemapDebounce();
      analysisWorkerClient.cancel();
      statsWorkerClient.cancel();
      treemapWorkerClient.cancel();
      state.pendingStatsTabIds.delete(targetTabId);
      state.staleStatsTabIds.delete(targetTabId);
      state.pendingTreemapTabIds.delete(targetTabId);
      state.staleTreemapTabIds.delete(targetTabId);
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        checkEpoch: tab.checkEpoch + 1,
        isProcessing: false,
        validationStatus: { kind: 'too-large', limitMb: 1 },
      }));
      outlineStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      statsStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      treemapStore.applyValidationStatus(targetTabId, { kind: 'too-large', limitMb: 1 });
      actions.clearXPathStatusForTab(targetTabId);
      actions.updateStatusViews();
      return;
    }

    let formatEpoch = 0;
    state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => {
      formatEpoch = tab.checkEpoch + 1;
      return { ...tab, checkEpoch: formatEpoch };
    });

    const formatWasUnmodifiedFile =
      targetTab.loadedFileBytes !== null && !targetTab.documentEditState.isModifiedSinceLoad;
    const formatAssumedEncoding = targetTab.documentEditState.lastAssumedEncoding;
    const formatPreDiagnostics = targetTab.documentEditState.lastPreDiagnostics;
    actions.setTabCheckingState(targetTabId);

    const formatOptions = resolveFormatWorkerOptions({
      indentStyle: state.indentStyle,
      hasLoadedFile: targetTab.loadedFileBytes !== null,
      isModifiedSinceLoad: targetTab.documentEditState.isModifiedSinceLoad,
      maxOutputChars: MAX_PREVIEW_BYTES,
      ...(formatAssumedEncoding !== undefined ? { assumedEncoding: formatAssumedEncoding } : {}),
    });

    const isStaleOrSwitched = (): boolean => {
      const latest = findTabById(state.tabsManager, targetTabId);
      return (
        !latest ||
        latest.id !== state.tabsManager.activeTabId ||
        shouldDiscardAsyncFormatResult({
          requestEpoch: formatEpoch,
          currentEpoch: latest.checkEpoch,
          sentText,
          currentText: state.editor?.getText() ?? '',
          isComposing: state.editor?.isComposing() ?? false,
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
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: errStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, errStatus);
      statsStore.applyValidationStatus(targetTabId, errStatus);
      treemapStore.applyValidationStatus(targetTabId, errStatus);
      state.staleStatsTabIds.delete(targetTabId);
      state.staleTreemapTabIds.delete(targetTabId);
      actions.updateStatusViews();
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
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: timeoutStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, timeoutStatus);
      statsStore.applyValidationStatus(targetTabId, timeoutStatus);
      treemapStore.applyValidationStatus(targetTabId, timeoutStatus);
      state.staleStatsTabIds.delete(targetTabId);
      state.staleTreemapTabIds.delete(targetTabId);
      actions.updateStatusViews();
      return;
    }

    if (outcome.status === 'error') {
      const errorStatus: ValidationStatus = {
        kind: 'format-failed',
        reason: 'internal-error',
        detail: outcome.message,
        diagnostics: [],
      };
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: errorStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, errorStatus);
      statsStore.applyValidationStatus(targetTabId, errorStatus);
      treemapStore.applyValidationStatus(targetTabId, errorStatus);
      state.staleStatsTabIds.delete(targetTabId);
      state.staleTreemapTabIds.delete(targetTabId);
      actions.updateStatusViews();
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
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        isProcessing: false,
        validationStatus: nextStatus,
      }));
      outlineStore.applyValidationStatus(targetTabId, nextStatus);
      statsStore.applyValidationStatus(targetTabId, nextStatus);
      treemapStore.applyValidationStatus(targetTabId, nextStatus);
      state.staleStatsTabIds.delete(targetTabId);
      state.staleTreemapTabIds.delete(targetTabId);
      actions.updateStatusViews();
      return;
    }

    if (formattedResult.changed) {
      state.editor?.replaceUndoable(formattedResult.formatted);
      const updatedState = state.editor?.getState() ?? null;
      const updatedText = updatedState?.doc.toString() ?? formattedResult.formatted;
      state.tabsManager = updateTab(state.tabsManager, targetTabId, (tab) => ({
        ...tab,
        editorState: updatedState,
        documentEditState: transitionDocumentEditState(tab.documentEditState, {
          type: 'format-succeeded',
          changed: true,
        }),
      }));
      actions.renderTabBar();
      actions.scheduleXPathLookupForTab(targetTabId, 0);
      void actions.runWorkerCheckForTab(targetTabId, updatedText);
    } else if (formatWasUnmodifiedFile) {
      void actions.runWorkerCheckForTab(targetTabId, sentText, {
        ...(formatAssumedEncoding !== undefined ? { assumedEncoding: formatAssumedEncoding } : {}),
        preDiagnostics: formatPreDiagnostics,
      });
    } else {
      void actions.runWorkerCheckForTab(targetTabId, sentText);
    }
  });
}
