/** Debounced, cancellable outline/stats/treemap/XPath worker scheduling. */
import { isStatsComputableStatus } from '../validationView';
import {
  OUTLINE_DEBOUNCE_MS,
  computeOutlineSourceSignature,
  shouldDiscardAsyncOutlineResult,
} from '../outline/outlineTreeModel';
import { STATS_DEBOUNCE_MS, shouldDiscardAsyncStatsResult } from '../stats/statsModel';
import { findTabById, updateTab } from '../tabsModel';
import { TREEMAP_DEBOUNCE_MS, shouldDiscardAsyncTreemapResult } from '../treemap/treemapModel';
import {
  XPATH_DEBOUNCE_MS,
  resolveCursorXPathFromOutline,
  shouldDiscardAsyncXPathResult,
  xpathStatusFromWorkerOutcome,
} from '../xpathCursor';
import { LARGE_TIER_TIMEOUT_MS } from '@xmlens/workers';
import { MAX_EDITABLE_BYTES, policyForText } from './constants';
import type { AppActions, AppContext } from './context';

export function createAnalysisScheduling(
  ctx: AppContext,
): Pick<
  AppActions,
  | 'clearDebounce'
  | 'clearXPathDebounce'
  | 'clearOutlineDebounce'
  | 'clearStatsDebounce'
  | 'clearTreemapDebounce'
  | 'scheduleXPathLookupForTab'
  | 'scheduleOutlineBuildForTab'
  | 'scheduleStatsBuildForTab'
  | 'scheduleTreemapBuildForTab'
  | 'suspendPendingTimersForTab'
> {
  const { state, actions } = ctx;
  const {
    workerClient,
    xpathWorkerClient,
    analysisWorkerClient,
    statsWorkerClient,
    treemapWorkerClient,
  } = ctx.clients;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  const clearDebounce = (): void => {
    if (state.debounceTimer !== null) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }
  };

  const clearXPathDebounce = (): void => {
    if (state.xpathDebounceTimer !== null) {
      clearTimeout(state.xpathDebounceTimer);
      state.xpathDebounceTimer = null;
    }
  };

  const clearOutlineDebounce = (): void => {
    if (state.outlineDebounceTimer !== null) {
      clearTimeout(state.outlineDebounceTimer);
      state.outlineDebounceTimer = null;
    }
  };

  const clearStatsDebounce = (): void => {
    if (state.statsDebounceTimer !== null) {
      clearTimeout(state.statsDebounceTimer);
      state.statsDebounceTimer = null;
    }
  };

  const clearTreemapDebounce = (): void => {
    if (state.treemapDebounceTimer !== null) {
      clearTimeout(state.treemapDebounceTimer);
      state.treemapDebounceTimer = null;
    }
  };

  const runXPathLookupForTab = async (
    tabId: string,
    xmlText: string,
    cursorOffset: number,
  ): Promise<void> => {
    let requestEpoch = 0;
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => {
      requestEpoch = tab.xpathEpoch + 1;
      return { ...tab, xpathEpoch: requestEpoch };
    });

    const targetTab = findTabById(state.tabsManager, tabId);
    if (!targetTab) {
      return;
    }

    const isActive = tabId === state.tabsManager.activeTabId;
    if (
      !isActive ||
      state.editor?.isComposing() ||
      xmlText.trim().length === 0 ||
      // UTF-16 length is a lower bound of UTF-8 bytes, so this is a constant-time over-limit check.
      xmlText.length > MAX_EDITABLE_BYTES ||
      targetTab.validationStatus.kind === 'huge' ||
      targetTab.validationStatus.kind === 'decode-error' ||
      targetTab.validationStatus.kind === 'too-large' ||
      targetTab.validationStatus.kind === 'read-error'
    ) {
      xpathWorkerClient.cancel();
      if (!state.editor?.isComposing()) {
        state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
          ...tab,
          xpathStatus: { kind: 'none' },
        }));
        if (tabId === state.tabsManager.activeTabId) {
          actions.updateXPathStatusView();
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
      isComposing: state.editor?.isComposing() ?? false,
    });
    if (outlineResolution.usedOutline) {
      xpathWorkerClient.cancel();
      state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
        ...tab,
        xpathStatus: outlineResolution.status,
      }));
      actions.updateXPathStatusView();
      return;
    }

    const xpathTimeoutMs = policyForText(xmlText).timeoutMs;
    const outcome = await xpathWorkerClient.getXPathAtOffset(
      xmlText,
      cursorOffset,
      xpathTimeoutMs !== undefined ? { timeoutMs: xpathTimeoutMs } : undefined,
    );
    const latestTab = findTabById(state.tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== state.tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncXPathResult({
        requestEpoch,
        currentEpoch: latestTab.xpathEpoch,
        sentText: xmlText,
        sentOffset: cursorOffset,
        currentText: state.editor?.getText() ?? '',
        currentOffset: state.editor?.headOffset() ?? 0,
        isComposing: state.editor?.isComposing() ?? false,
      })
    ) {
      return;
    }

    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      xpathStatus: xpathStatusFromWorkerOutcome(outcome),
    }));
    actions.updateXPathStatusView();
  };

  function scheduleXPathLookupForTab(tabId: string, delayMs: number = XPATH_DEBOUNCE_MS): void {
    clearXPathDebounce();
    xpathWorkerClient.cancel();
    if (tabId !== state.tabsManager.activeTabId || state.editor?.isComposing()) {
      return;
    }
    const currentText = state.editor?.getText() ?? '';
    const currentOffset = state.editor?.headOffset() ?? 0;
    if (delayMs <= 0) {
      void runXPathLookupForTab(tabId, currentText, currentOffset);
      return;
    }
    state.xpathDebounceTimer = setTimeout(() => {
      state.xpathDebounceTimer = null;
      if (tabId !== state.tabsManager.activeTabId || state.editor?.isComposing()) {
        return;
      }
      void runXPathLookupForTab(
        tabId,
        state.editor?.getText() ?? '',
        state.editor?.headOffset() ?? 0,
      );
    }, delayMs);
  }

  const runOutlineBuildForTab = async (tabId: string, xmlText: string): Promise<void> => {
    const targetTab = findTabById(state.tabsManager, tabId);
    if (!targetTab || tabId !== state.tabsManager.activeTabId) {
      return;
    }
    if (state.editor?.isComposing()) {
      state.pendingOutlineTabIds.add(tabId);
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
    const outlineTimeoutMs = policyForText(xmlText).timeoutMs;
    const outcome = await analysisWorkerClient.buildOutline(
      xmlText,
      undefined,
      outlineTimeoutMs !== undefined ? { timeoutMs: outlineTimeoutMs } : undefined,
    );
    const latestTab = findTabById(state.tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== state.tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncOutlineResult({
        requestEpoch,
        currentEpoch: outlineStore.getEntry(tabId).outlineEpoch,
        sentText: xmlText,
        currentText: state.editor?.getText() ?? '',
        isComposing: state.editor?.isComposing() ?? false,
      }) ||
      latestTab.validationStatus.kind !== 'checked' ||
      !latestTab.validationStatus.result.wellFormed
    ) {
      outlineStore.finishCancelledOrDiscarded(tabId);
      if (state.editor?.isComposing()) {
        state.pendingOutlineTabIds.add(tabId);
      }
      return;
    }

    outlineStore.applyWorkerOutcome(tabId, outcome, {
      sourceSignature: computeOutlineSourceSignature(xmlText),
    });
    outlineStore.syncFromCaretOffset(tabId, state.editor?.headOffset() ?? 0);
  };

  function scheduleOutlineBuildForTab(
    tabId: string,
    xmlText: string,
    delayMs: number = OUTLINE_DEBOUNCE_MS,
  ): void {
    clearOutlineDebounce();
    analysisWorkerClient.cancel();
    if (tabId !== state.tabsManager.activeTabId) {
      state.pendingOutlineTabIds.add(tabId);
      return;
    }
    if (state.editor?.isComposing()) {
      state.pendingOutlineTabIds.add(tabId);
      return;
    }
    const targetTab = findTabById(state.tabsManager, tabId);
    if (
      !targetTab ||
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      return;
    }
    state.pendingOutlineTabIds.delete(tabId);
    if (delayMs <= 0) {
      void runOutlineBuildForTab(tabId, xmlText);
      return;
    }
    state.outlineDebounceTimer = setTimeout(() => {
      state.outlineDebounceTimer = null;
      if (tabId !== state.tabsManager.activeTabId) {
        state.pendingOutlineTabIds.add(tabId);
        return;
      }
      if (state.editor?.isComposing()) {
        state.pendingOutlineTabIds.add(tabId);
        return;
      }
      void runOutlineBuildForTab(tabId, state.editor?.getText() ?? '');
    }, delayMs);
  }

  const runStatsBuildForTab = async (tabId: string, xmlText: string): Promise<void> => {
    const targetTab = findTabById(state.tabsManager, tabId);
    if (!targetTab || tabId !== state.tabsManager.activeTabId) {
      return;
    }
    if (outlineStore.activeSideTab.value !== 'stats') {
      state.staleStatsTabIds.add(tabId);
      return;
    }
    if (state.editor?.isComposing()) {
      state.pendingStatsTabIds.add(tabId);
      return;
    }
    if (!isStatsComputableStatus(targetTab.validationStatus)) {
      state.staleStatsTabIds.delete(tabId);
      statsStore.applyValidationStatus(tabId, targetTab.validationStatus);
      return;
    }

    const requestEpoch = statsStore.beginRequest(tabId);
    // Huge tabs stream statistics from the retained raw bytes; others analyze the editor text.
    const hugeBytes = targetTab.hugeFileBytes !== null ? targetTab.loadedFileBytes : null;
    const statsPolicy = policyForText(hugeBytes !== null ? '' : xmlText);
    const outcome =
      hugeBytes !== null
        ? await statsWorkerClient.computeStatsFromBytes(
            hugeBytes,
            targetTab.loadedEncodingInfo?.encoding ?? 'UTF-8',
            undefined,
            { timeoutMs: LARGE_TIER_TIMEOUT_MS },
          )
        : await statsWorkerClient.computeStats(
            xmlText,
            undefined,
            statsPolicy.timeoutMs !== undefined ? { timeoutMs: statsPolicy.timeoutMs } : undefined,
          );
    const latestTab = findTabById(state.tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== state.tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncStatsResult({
        requestEpoch,
        currentEpoch: statsStore.getEntry(tabId).statsEpoch,
        sentText: xmlText,
        currentText: state.editor?.getText() ?? '',
        isComposing: state.editor?.isComposing() ?? false,
      }) ||
      !isStatsComputableStatus(latestTab.validationStatus)
    ) {
      statsStore.finishCancelledOrDiscarded(tabId);
      if (state.editor?.isComposing()) {
        state.pendingStatsTabIds.add(tabId);
      }
      return;
    }

    state.staleStatsTabIds.delete(tabId);
    statsStore.applyWorkerOutcome(tabId, outcome);
  };

  function scheduleStatsBuildForTab(
    tabId: string,
    xmlText: string,
    delayMs: number = STATS_DEBOUNCE_MS,
  ): void {
    clearStatsDebounce();
    statsWorkerClient.cancel();
    if (tabId !== state.tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'stats') {
      state.staleStatsTabIds.add(tabId);
      return;
    }
    if (state.editor?.isComposing()) {
      state.pendingStatsTabIds.add(tabId);
      return;
    }
    const targetTab = findTabById(state.tabsManager, tabId);
    if (!targetTab || !isStatsComputableStatus(targetTab.validationStatus)) {
      return;
    }
    state.pendingStatsTabIds.delete(tabId);
    if (delayMs <= 0) {
      void runStatsBuildForTab(tabId, xmlText);
      return;
    }
    state.statsDebounceTimer = setTimeout(() => {
      state.statsDebounceTimer = null;
      if (tabId !== state.tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'stats') {
        state.staleStatsTabIds.add(tabId);
        return;
      }
      if (state.editor?.isComposing()) {
        state.pendingStatsTabIds.add(tabId);
        return;
      }
      void runStatsBuildForTab(tabId, state.editor?.getText() ?? '');
    }, delayMs);
  }

  const runTreemapBuildForTab = async (tabId: string, xmlText: string): Promise<void> => {
    const targetTab = findTabById(state.tabsManager, tabId);
    if (!targetTab || tabId !== state.tabsManager.activeTabId) {
      return;
    }
    if (outlineStore.activeSideTab.value !== 'treemap') {
      state.staleTreemapTabIds.add(tabId);
      return;
    }
    if (state.editor?.isComposing()) {
      state.pendingTreemapTabIds.add(tabId);
      return;
    }
    if (
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      state.staleTreemapTabIds.delete(tabId);
      treemapStore.applyValidationStatus(tabId, targetTab.validationStatus);
      return;
    }

    const requestEpoch = treemapStore.beginRequest(tabId);
    const treemapTimeoutMs = policyForText(xmlText).timeoutMs;
    const outcome = await treemapWorkerClient.buildOutline(
      xmlText,
      undefined,
      treemapTimeoutMs !== undefined ? { timeoutMs: treemapTimeoutMs } : undefined,
    );
    const latestTab = findTabById(state.tabsManager, tabId);
    if (
      !latestTab ||
      latestTab.id !== state.tabsManager.activeTabId ||
      outcome.status === 'cancelled' ||
      shouldDiscardAsyncTreemapResult({
        requestEpoch,
        currentEpoch: treemapStore.getEntry(tabId).treemapEpoch,
        sentText: xmlText,
        currentText: state.editor?.getText() ?? '',
        isComposing: state.editor?.isComposing() ?? false,
      }) ||
      latestTab.validationStatus.kind !== 'checked' ||
      !latestTab.validationStatus.result.wellFormed
    ) {
      treemapStore.finishCancelledOrDiscarded(tabId);
      if (state.editor?.isComposing()) {
        state.pendingTreemapTabIds.add(tabId);
      }
      return;
    }

    state.staleTreemapTabIds.delete(tabId);
    treemapStore.applyWorkerOutcome(tabId, outcome);
    treemapStore.syncFromCaretOffset(tabId, state.editor?.headOffset() ?? 0);
  };

  function scheduleTreemapBuildForTab(
    tabId: string,
    xmlText: string,
    delayMs: number = TREEMAP_DEBOUNCE_MS,
  ): void {
    clearTreemapDebounce();
    treemapWorkerClient.cancel();
    if (tabId !== state.tabsManager.activeTabId || outlineStore.activeSideTab.value !== 'treemap') {
      state.staleTreemapTabIds.add(tabId);
      return;
    }
    if (state.editor?.isComposing()) {
      state.pendingTreemapTabIds.add(tabId);
      return;
    }
    const targetTab = findTabById(state.tabsManager, tabId);
    if (
      !targetTab ||
      targetTab.validationStatus.kind !== 'checked' ||
      !targetTab.validationStatus.result.wellFormed
    ) {
      return;
    }
    state.pendingTreemapTabIds.delete(tabId);
    if (delayMs <= 0) {
      void runTreemapBuildForTab(tabId, xmlText);
      return;
    }
    state.treemapDebounceTimer = setTimeout(() => {
      state.treemapDebounceTimer = null;
      if (
        tabId !== state.tabsManager.activeTabId ||
        outlineStore.activeSideTab.value !== 'treemap'
      ) {
        state.staleTreemapTabIds.add(tabId);
        return;
      }
      if (state.editor?.isComposing()) {
        state.pendingTreemapTabIds.add(tabId);
        return;
      }
      void runTreemapBuildForTab(tabId, state.editor?.getText() ?? '');
    }, delayMs);
  }

  const suspendPendingTimersForTab = (tabId: string): void => {
    if (state.debounceTimer !== null) {
      clearDebounce();
      state.pendingRecheckTabIds.add(tabId);
    }
    if (state.outlineDebounceTimer !== null) {
      clearOutlineDebounce();
      state.pendingOutlineTabIds.add(tabId);
    }
    if (state.statsDebounceTimer !== null) {
      clearStatsDebounce();
      state.staleStatsTabIds.add(tabId);
    }
    if (state.treemapDebounceTimer !== null) {
      clearTreemapDebounce();
      state.staleTreemapTabIds.add(tabId);
    }
    clearXPathDebounce();
    workerClient.cancel();
    xpathWorkerClient.cancel();
    analysisWorkerClient.cancel();
    statsWorkerClient.cancel();
    treemapWorkerClient.cancel();

    if (outlineStore.getEntry(tabId).isLoading) {
      state.pendingOutlineTabIds.add(tabId);
    }
    if (statsStore.getEntry(tabId).isLoading) {
      state.staleStatsTabIds.add(tabId);
    }
    if (treemapStore.getEntry(tabId).isLoading) {
      state.staleTreemapTabIds.add(tabId);
    }
    outlineStore.invalidateTab(tabId);
    statsStore.invalidateTab(tabId);
    treemapStore.invalidateTab(tabId);

    const tab = findTabById(state.tabsManager, tabId);
    if (tab && tab.isProcessing) {
      state.pendingRecheckTabIds.add(tabId);
      state.tabsManager = updateTab(state.tabsManager, tabId, (current) => ({
        ...current,
        isProcessing: false,
        checkEpoch: current.checkEpoch + 1,
        xpathEpoch: current.xpathEpoch + 1,
      }));
    } else if (tab) {
      state.tabsManager = updateTab(state.tabsManager, tabId, (current) => ({
        ...current,
        xpathEpoch: current.xpathEpoch + 1,
      }));
    }
  };
  return {
    clearDebounce,
    clearXPathDebounce,
    clearOutlineDebounce,
    clearStatsDebounce,
    clearTreemapDebounce,
    scheduleXPathLookupForTab,
    scheduleOutlineBuildForTab,
    scheduleStatsBuildForTab,
    scheduleTreemapBuildForTab,
    suspendPendingTimersForTab,
  };
}
