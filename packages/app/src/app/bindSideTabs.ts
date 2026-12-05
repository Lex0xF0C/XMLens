/** Side inspector tabs (diagnostics, outline, stats, treemap) and Preact panel mounting. */
import { h, render } from 'preact';
import { OutlinePanel } from '../outline/OutlinePanel';
import { type SideInspectorTab } from '../outline/outlineStore';
import { StatsPanel } from '../stats/StatsPanel';
import { TreemapPanel } from '../treemap/TreemapPanel';
import { CATALOGS } from './catalogs';
import type { AppContext } from './context';

export function bindSideTabs(ctx: AppContext): void {
  const { state, actions } = ctx;
  const {
    sideTabList,
    diagSideTabBtn,
    outlineSideTabBtn,
    statsSideTabBtn,
    treemapSideTabBtn,
    diagnosticsBody,
    outlineBody,
    statsBody,
    treemapBody,
    xpath,
  } = ctx.dom;
  const { outlineStore, statsStore, treemapStore } = ctx.stores;

  const sideTabsOrder: readonly SideInspectorTab[] = [
    'diagnostics',
    'outline',
    'stats',
    'treemap',
    'xpath',
  ];
  const sideTabButtons: Readonly<Record<SideInspectorTab, HTMLButtonElement>> = {
    diagnostics: diagSideTabBtn,
    outline: outlineSideTabBtn,
    stats: statsSideTabBtn,
    treemap: treemapSideTabBtn,
    xpath: xpath.tabBtn,
  };

  const switchSideTab = (nextTab: SideInspectorTab): void => {
    outlineStore.setActiveSideTab(nextTab);
    const isDiag = nextTab === 'diagnostics';
    const isOutline = nextTab === 'outline';
    const isStats = nextTab === 'stats';
    const isTreemap = nextTab === 'treemap';
    const isXPath = nextTab === 'xpath';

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

    xpath.tabBtn.classList.toggle('is-active', isXPath);
    xpath.tabBtn.setAttribute('aria-selected', isXPath ? 'true' : 'false');
    xpath.tabBtn.tabIndex = isXPath ? 0 : -1;

    diagnosticsBody.hidden = !isDiag;
    outlineBody.hidden = !isOutline;
    statsBody.hidden = !isStats;
    treemapBody.hidden = !isTreemap;
    xpath.body.hidden = !isXPath;

    if (isOutline) {
      const activeTab = actions.getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        !outlineStore.getEntry(activeTab.id).isLoading
      ) {
        const outlineKind = outlineStore.getEntry(activeTab.id).outlineState.kind;
        if (outlineKind !== 'ok' && outlineKind !== 'truncated') {
          actions.scheduleOutlineBuildForTab(activeTab.id, state.editor?.getText() ?? '', 0);
        } else {
          outlineStore.syncFromCaretOffset(activeTab.id, state.editor?.headOffset() ?? 0);
        }
      }
    } else if (isStats) {
      const activeTab = actions.getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        !statsStore.getEntry(activeTab.id).isLoading
      ) {
        const statsKind = statsStore.getEntry(activeTab.id).statsState.kind;
        if (
          state.pendingStatsTabIds.delete(activeTab.id) ||
          state.staleStatsTabIds.has(activeTab.id) ||
          (statsKind !== 'ok' && statsKind !== 'truncated')
        ) {
          actions.scheduleStatsBuildForTab(activeTab.id, state.editor?.getText() ?? '', 0);
        }
      } else if (
        activeTab.validationStatus.kind !== 'checked' ||
        !activeTab.validationStatus.result.wellFormed
      ) {
        statsStore.applyValidationStatus(activeTab.id, activeTab.validationStatus);
      }
    } else if (isTreemap) {
      const activeTab = actions.getCurrentTab();
      if (
        activeTab.validationStatus.kind === 'checked' &&
        activeTab.validationStatus.result.wellFormed &&
        !treemapStore.getEntry(activeTab.id).isLoading
      ) {
        const treemapKind = treemapStore.getEntry(activeTab.id).treemapState.kind;
        if (
          state.pendingTreemapTabIds.delete(activeTab.id) ||
          state.staleTreemapTabIds.has(activeTab.id) ||
          treemapKind !== 'ok'
        ) {
          actions.scheduleTreemapBuildForTab(activeTab.id, state.editor?.getText() ?? '', 0);
        } else {
          treemapStore.syncFromCaretOffset(activeTab.id, state.editor?.headOffset() ?? 0);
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

  xpath.tabBtn.addEventListener('click', () => {
    switchSideTab('xpath');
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
            ? 'xpath'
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
        state.editor?.setSelection(offset, {
          focus: true,
          scrollIntoView: true,
        });
        actions.scheduleXPathLookupForTab(state.tabsManager.activeTabId, 0);
      },
    }),
    outlineBody,
  );

  render(
    h(StatsPanel, {
      store: statsStore,
      catalogs: CATALOGS,
      onSelectOffset: (offset: number) => {
        state.editor?.setSelection(offset, {
          focus: true,
          scrollIntoView: true,
        });
        actions.scheduleXPathLookupForTab(state.tabsManager.activeTabId, 0);
      },
    }),
    statsBody,
  );

  render(
    h(TreemapPanel, {
      store: treemapStore,
      catalogs: CATALOGS,
      getDocumentFilename: () => actions.getCurrentTab().filename ?? 'untitled.xml',
      onSelectOffset: (offset: number) => {
        state.editor?.setSelection(offset, {
          focus: true,
          scrollIntoView: true,
        });
        actions.scheduleXPathLookupForTab(state.tabsManager.activeTabId, 0);
      },
    }),
    treemapBody,
  );
}
