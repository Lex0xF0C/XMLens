/** Tab bar keyboard handling and close-tab dialog events. */
import { getAdjacentTabId } from '../tabsModel';
import type { AppContext } from './context';

export function bindTabEvents(ctx: AppContext): void {
  const { state, actions } = ctx;
  const { tabList, closeTabBtn, newTabBtn, closeTabDialog, closeTabKeepBtn, closeTabDiscardBtn } =
    ctx.dom;

  tabList.addEventListener('keydown', (event) => {
    const focusedTabBtn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '[role="tab"]',
    );
    if (!focusedTabBtn) {
      return;
    }
    const focusedTabId = focusedTabBtn.dataset.tabId ?? state.tabsManager.activeTabId;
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
      const targetId = getAdjacentTabId(state.tabsManager, focusedTabId, direction);
      if (targetId) {
        actions.switchToTab(targetId);
        tabList.querySelector<HTMLButtonElement>(`[data-tab-id="${targetId}"]`)?.focus();
      }
      return;
    }
    if (event.key === 'Delete') {
      event.preventDefault();
      actions.requestCloseTab(focusedTabId, focusedTabBtn);
    }
  });

  newTabBtn.addEventListener('click', () => {
    if (state.editor?.isComposing()) {
      return;
    }
    actions.createAndActivateBlankTab();
  });

  closeTabBtn.addEventListener('click', () => {
    actions.requestCloseTab(state.tabsManager.activeTabId, closeTabBtn);
  });

  closeTabKeepBtn.addEventListener('click', () => {
    closeTabDialog.close();
  });

  closeTabDiscardBtn.addEventListener('click', () => {
    const targetId = state.pendingCloseTabId;
    state.pendingCloseTabId = null;
    state.restoreFocusOnCloseCancel = false;
    closeTabDialog.close();
    if (targetId) {
      actions.performCloseTab(targetId);
      const nextBtn = tabList.querySelector<HTMLButtonElement>(
        `[data-tab-id="${state.tabsManager.activeTabId}"]`,
      );
      nextBtn?.focus();
    }
  });

  closeTabDialog.addEventListener('close', () => {
    const returnEl = state.pendingCloseReturnFocusEl;
    const shouldRestore = state.restoreFocusOnCloseCancel;
    state.pendingCloseReturnFocusEl = null;
    state.pendingCloseTabId = null;
    state.restoreFocusOnCloseCancel = false;
    if (shouldRestore) {
      if (returnEl && document.contains(returnEl)) {
        returnEl.focus();
      } else {
        closeTabBtn.focus();
      }
    }
  });
}
