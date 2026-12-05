/** XML comparison dialog: picks another open tab, runs the diff worker, lists the differences. */
import type { XmlDifference } from '@xmlens/core';
import { formatTabDisplayLabel } from '../tabsModel';
import { jumpRange, mapDiffCallResult, valueChangeParts } from '../diff/diffSummary';
import type { AppActions, AppContext } from './context';

export function createDiffDialog(ctx: AppContext): Pick<AppActions, 'applyDiffLocale'> {
  const { state, t, actions } = ctx;
  const d = ctx.dom.diff;
  const { diffWorkerClient } = ctx.clients;
  let running = false;

  const applyDiffLocale = (): void => {
    d.openBtn.textContent = t('toolbar.diff');
    d.title.textContent = t('diff.dialog.title');
    d.intro.textContent = t('diff.dialog.intro');
    d.otherLabel.textContent = t('diff.dialog.otherLabel');
    d.whitespaceText.textContent = t('diff.option.ignoreWhitespace');
    d.commentsText.textContent = t('diff.option.ignoreComments');
    d.resultList.setAttribute('aria-label', t('diff.dialog.resultsLabel'));
    d.closeBtn.textContent = t('diff.dialog.close');
    d.runBtn.textContent = t('diff.dialog.run');
  };

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const clearResults = (): void => {
    d.resultList.replaceChildren();
    d.resultList.hidden = true;
  };

  const fillOtherTabs = (): void => {
    actions.saveActiveEditorSnapshot();
    const previous = d.otherSelect.value;
    d.otherSelect.replaceChildren();
    const activeId = state.tabsManager.activeTabId;
    for (const tab of state.tabsManager.tabs) {
      if (tab.id === activeId) {
        continue;
      }
      const opt = document.createElement('option');
      opt.value = tab.id;
      opt.textContent = formatTabDisplayLabel(tab);
      d.otherSelect.appendChild(opt);
    }
    if (d.otherSelect.options.length === 0) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = t('diff.dialog.noOtherTab');
      d.otherSelect.appendChild(none);
    } else if ([...d.otherSelect.options].some((o) => o.value === previous)) {
      d.otherSelect.value = previous;
    }
    d.otherSelect.disabled = d.otherSelect.value === '';
    d.runBtn.disabled = d.otherSelect.value === '';
  };

  const itemText = (diff: XmlDifference): string =>
    t('diff.item', {
      kind: t(`diff.kind.${diff.kind}`),
      type: t(`diff.nodeType.${diff.nodeType}`),
      path: diff.path,
    });

  const renderDifferences = (differences: readonly XmlDifference[]): void => {
    d.resultList.replaceChildren();
    for (const diff of differences) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `diff-item diff-item-${diff.kind}`;
      btn.textContent = itemText(diff);
      const values = valueChangeParts(diff);
      if (values !== null) {
        const detail = document.createElement('span');
        detail.className = 'diff-values';
        detail.textContent = t('diff.values', {
          left: values.left ?? t('diff.value.none'),
          right: values.right ?? t('diff.value.none'),
        });
        btn.appendChild(detail);
      }
      btn.addEventListener('click', () => {
        const range = jumpRange(diff);
        d.dialog.close();
        state.editor?.setSelectionRange(range.from, range.to, {
          focus: true,
          scrollIntoView: true,
        });
      });
      li.appendChild(btn);
      d.resultList.appendChild(li);
    }
    d.resultList.hidden = differences.length === 0;
  };

  const run = async (): Promise<void> => {
    if (running) {
      return;
    }
    actions.saveActiveEditorSnapshot();
    clearResults();
    const other = state.tabsManager.tabs.find((tab) => tab.id === d.otherSelect.value);
    if (other === undefined) {
      say(t('diff.dialog.noOtherTab'));
      return;
    }
    const left = state.editor?.getText() ?? '';
    const right = other.editorState?.doc.toString() ?? '';
    if (left.trim() === '' || right.trim() === '') {
      say(t('diff.dialog.empty'));
      return;
    }
    running = true;
    d.runBtn.disabled = true;
    say(t('diff.dialog.running'));
    try {
      const call = await diffWorkerClient.diff(left, right, {
        ignoreWhitespace: d.whitespaceInput.checked,
        ignoreComments: d.commentsInput.checked,
      });
      const mapped = mapDiffCallResult(call);
      if (mapped === null) {
        return;
      }
      switch (mapped.status) {
        case 'timeout':
          say(t('diff.result.timeout'));
          return;
        case 'error':
          say(t('diff.result.error', { detail: mapped.message }));
          return;
        case 'not-well-formed':
          say(t(mapped.side === 'left' ? 'diff.result.leftInvalid' : 'diff.result.rightInvalid'));
          return;
        case 'too-large':
          say(t('diff.result.tooLarge'));
          return;
        case 'diff': {
          const { differences, equal, truncated } = mapped.result;
          if (equal) {
            say(t('diff.result.equal'));
            return;
          }
          say(
            truncated
              ? t('diff.result.truncated', { count: differences.length })
              : t('diff.result.count', { count: differences.length }),
          );
          renderDifferences(differences);
        }
      }
    } finally {
      running = false;
      d.runBtn.disabled = d.otherSelect.value === '';
    }
  };

  d.openBtn.addEventListener('click', () => {
    applyDiffLocale();
    say('');
    clearResults();
    fillOtherTabs();
    if (!d.dialog.open) {
      d.dialog.showModal();
    }
    (d.otherSelect.disabled ? d.closeBtn : d.otherSelect).focus();
  });
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    diffWorkerClient.cancel();
    d.openBtn.focus();
  });
  d.runBtn.addEventListener('click', () => void run());

  return { applyDiffLocale };
}
