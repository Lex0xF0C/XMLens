/** "Open in Braceglass" toolbar button and its status-bar message (ADR-0027). */
import {
  buildBraceglassOpenMessage,
  sendToBraceglass,
  windowHandoffHost,
  type BraceglassHandoffOutcome,
} from '../handoff/braceglassHandoff';
import type { AppActions, AppContext } from './context';

type HandoffStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'opening'; readonly name: string }
  | BraceglassHandoffOutcome;

export function createBraceglassHandoff(
  ctx: AppContext,
): Pick<AppActions, 'applyBraceglassLocale'> {
  const { state, t, actions } = ctx;
  const { braceglassBtn, statusHandoffField } = ctx.dom;
  let status: HandoffStatus = { kind: 'idle' };
  let sequence = 0;

  const renderStatus = (): void => {
    let text = '';
    switch (status.kind) {
      case 'idle':
        break;
      case 'opening':
        text = t('handoff.status.opening', { name: status.name });
        break;
      case 'sent':
        text = t('handoff.status.sent', { name: status.name });
        break;
      case 'blocked':
        text = t('handoff.status.blocked');
        break;
      case 'no-answer':
        text = t('handoff.status.noAnswer');
        break;
      case 'too-large':
        text = t('handoff.status.tooLarge');
        break;
    }
    statusHandoffField.textContent = text;
    statusHandoffField.hidden = text === '';
  };

  const applyBraceglassLocale = (): void => {
    braceglassBtn.textContent = t('toolbar.openInBraceglass');
    braceglassBtn.title = t('toolbar.openInBraceglassHint');
    renderStatus();
  };

  braceglassBtn.addEventListener('click', () => {
    if (state.editor?.isComposing()) {
      return;
    }
    const tab = actions.getCurrentTab();
    if (tab.hugeFileBytes !== null) {
      return;
    }
    actions.saveActiveEditorSnapshot();
    const message = buildBraceglassOpenMessage(tab.filename, state.editor?.getText() ?? '');
    const run = ++sequence;
    status = { kind: 'opening', name: message.name };
    renderStatus();
    // Called synchronously inside the click handler so the browser allows the new window.
    void sendToBraceglass(windowHandoffHost(window), message).then((outcome) => {
      if (run === sequence) {
        status = outcome;
        renderStatus();
      }
    });
  });

  return { applyBraceglassLocale };
}
