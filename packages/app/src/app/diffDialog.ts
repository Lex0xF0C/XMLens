/**
 * XML comparison dialog: compares the active document (left) with another open tab, a Project
 * file, or a file from disk (right) in the diff worker, then shows the differences as a list or
 * side by side.
 */
import type { XmlDifference } from '@xmlens/core';
import { decodeXmlBytes } from '../decodeXml';
import {
  buildLineView,
  jumpRange,
  mapDiffCallResult,
  valueChangeParts,
  type LineView,
} from '../diff/diffSummary';
import type { ProjectContext } from '../project/projectContext';
import { formatTabDisplayLabel } from '../tabsModel';
import type { AppActions, AppContext } from './context';

/** Largest file compared from the Project or from disk (raw bytes). */
const DIFF_MAX_FILE_BYTES = 5 * 1024 * 1024;

type DiffSource = 'tab' | 'project' | 'file';
type LoadedRight =
  | { readonly ok: true; readonly text: string }
  | {
      readonly ok: false;
      readonly messageKey: Parameters<AppContext['t']>[0];
      readonly params?: Record<string, string>;
    };

export function createDiffDialog(ctx: AppContext): Pick<AppActions, 'applyDiffLocale'> {
  const { state, t, actions } = ctx;
  const d = ctx.dom.diff;
  const { diffWorkerClient } = ctx.clients;
  let running = false;
  let project: ProjectContext | null = null;
  let pickedFile: { readonly name: string; readonly bytes: Uint8Array } | null = null;
  let lastView: {
    readonly left: string;
    readonly right: string;
    readonly differences: readonly XmlDifference[];
  } | null = null;

  const source = (): DiffSource =>
    d.sourceSelect.value === 'project'
      ? 'project'
      : d.sourceSelect.value === 'file'
        ? 'file'
        : 'tab';

  const applyDiffLocale = (): void => {
    d.openBtn.textContent = t('toolbar.diff');
    d.title.textContent = t('diff.dialog.title');
    d.intro.textContent = t('diff.dialog.intro');
    d.sourceLabel.textContent = t('diff.source.label');
    d.sourceTabOption.textContent = t('diff.source.tab');
    d.sourceProjectOption.textContent = t('diff.source.project');
    d.sourceFileOption.textContent = t('diff.source.file');
    d.chooseFileBtn.textContent = t('diff.source.chooseFile');
    d.fileSummary.textContent =
      pickedFile === null
        ? t('diff.source.noFile')
        : t('diff.source.selectedFile', { name: pickedFile.name });
    d.viewLabel.textContent = t('diff.view.label');
    d.viewListOption.textContent = t('diff.view.list');
    d.viewSideOption.textContent = t('diff.view.side');
    d.leftHeading.textContent = t('diff.side.left');
    d.rightHeading.textContent = t('diff.side.right');
    d.leftPane.setAttribute('aria-label', t('diff.side.leftLabel'));
    d.rightPane.setAttribute('aria-label', t('diff.side.rightLabel'));
    d.otherLabel.textContent = t(
      source() === 'project' ? 'diff.source.projectLabel' : 'diff.dialog.otherLabel',
    );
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
    d.sideView.hidden = true;
    d.leftPane.replaceChildren();
    d.rightPane.replaceChildren();
    d.dialog.classList.remove('is-wide');
    lastView = null;
  };

  const addOption = (select: HTMLSelectElement, value: string, label: string): void => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    select.appendChild(opt);
  };

  const updateRunState = (): void => {
    const s = source();
    d.runBtn.disabled =
      s === 'file' ? pickedFile === null : d.otherSelect.value === '' || d.otherSelect.disabled;
  };

  /** Fills the "other" select for the chosen source and shows the matching controls. */
  const renderSource = (): void => {
    if (project === null && d.sourceSelect.value === 'project') {
      d.sourceSelect.value = 'tab';
    }
    d.sourceProjectOption.hidden = project === null;
    d.sourceProjectOption.disabled = project === null;
    const s = source();
    d.otherField.hidden = s === 'file';
    d.fileRow.hidden = s !== 'file';
    const previous = d.otherSelect.value;
    d.otherSelect.replaceChildren();
    if (s === 'tab') {
      const activeId = state.tabsManager.activeTabId;
      for (const tab of state.tabsManager.tabs) {
        if (tab.id !== activeId) {
          addOption(d.otherSelect, tab.id, formatTabDisplayLabel(tab));
        }
      }
      if (d.otherSelect.options.length === 0) {
        addOption(d.otherSelect, '', t('diff.dialog.noOtherTab'));
      }
    } else if (s === 'project' && project !== null) {
      for (const path of project.paths.filter((p) => !p.endsWith('.json')).sort()) {
        addOption(d.otherSelect, path, path);
      }
      if (d.otherSelect.options.length === 0) {
        addOption(d.otherSelect, '', t('diff.source.noProjectFiles'));
      }
    }
    if ([...d.otherSelect.options].some((o) => o.value === previous)) {
      d.otherSelect.value = previous;
    }
    d.otherSelect.disabled = d.otherSelect.value === '';
    applyDiffLocale();
    updateRunState();
  };

  const itemText = (diff: XmlDifference): string =>
    t('diff.item', {
      kind: t(`diff.kind.${diff.kind}`),
      type: t(`diff.nodeType.${diff.nodeType}`),
      path: diff.path,
    });

  const selectInActive = (diff: XmlDifference): void => {
    const range = jumpRange(diff);
    d.dialog.close();
    state.editor?.setSelectionRange(range.from, range.to, { focus: true, scrollIntoView: true });
  };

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
      btn.addEventListener('click', () => selectInActive(diff));
      li.appendChild(btn);
      d.resultList.appendChild(li);
    }
  };

  const fillPane = (pane: HTMLElement, view: LineView): void => {
    pane.replaceChildren();
    for (const row of view.rows) {
      const li = document.createElement('li');
      li.className = row.mark === null ? 'diff-line' : `diff-line diff-line-${row.mark}`;
      li.value = row.number;
      li.textContent = row.text === '' ? ' ' : row.text;
      if (row.mark !== null) {
        li.setAttribute(
          'data-mark',
          t(`diff.kind.${row.mark === 'changed' ? 'changed' : row.mark}`),
        );
      }
      pane.appendChild(li);
    }
  };

  /** Shows either the list or the two line columns for the last result. */
  const renderView = (): void => {
    if (lastView === null || lastView.differences.length === 0) {
      d.resultList.hidden = true;
      d.sideView.hidden = true;
      d.dialog.classList.remove('is-wide');
      return;
    }
    const side = d.viewSelect.value === 'side';
    d.resultList.hidden = side;
    d.sideView.hidden = !side;
    d.dialog.classList.toggle('is-wide', side);
    if (side) {
      const left = buildLineView(lastView.left, lastView.differences, 'left');
      const right = buildLineView(lastView.right, lastView.differences, 'right');
      fillPane(d.leftPane, left);
      fillPane(d.rightPane, right);
      d.sideNote.textContent =
        left.truncated || right.truncated
          ? t('diff.side.truncated', { max: 2000 })
          : t('diff.side.legend');
    }
  };

  const loadRight = async (): Promise<LoadedRight> => {
    const s = source();
    if (s === 'tab') {
      const other = state.tabsManager.tabs.find((tab) => tab.id === d.otherSelect.value);
      return other === undefined
        ? { ok: false, messageKey: 'diff.dialog.noOtherTab' }
        : { ok: true, text: other.editorState?.doc.toString() ?? '' };
    }
    let name: string;
    let bytes: Uint8Array;
    if (s === 'project') {
      const path = d.otherSelect.value;
      const current = project ?? (await actions.loadProjectContext());
      if (current === null || path === '') {
        return { ok: false, messageKey: 'diff.source.noProjectFiles' };
      }
      const read = await current.fs.read(path);
      if (!read.ok) {
        return { ok: false, messageKey: 'diff.source.readFailed', params: { name: path } };
      }
      name = path;
      bytes = read.bytes;
    } else {
      if (pickedFile === null) {
        return { ok: false, messageKey: 'diff.source.noFile' };
      }
      name = pickedFile.name;
      bytes = pickedFile.bytes;
    }
    if (bytes.byteLength > DIFF_MAX_FILE_BYTES) {
      return { ok: false, messageKey: 'diff.source.tooLarge', params: { name } };
    }
    const decoded = decodeXmlBytes(bytes);
    if (!decoded.ok) {
      return { ok: false, messageKey: 'diff.source.decodeFailed', params: { name } };
    }
    return { ok: true, text: decoded.text };
  };

  const run = async (): Promise<void> => {
    if (running) {
      return;
    }
    actions.saveActiveEditorSnapshot();
    clearResults();
    running = true;
    d.runBtn.disabled = true;
    try {
      const loaded = await loadRight();
      if (!loaded.ok) {
        say(t(loaded.messageKey, loaded.params));
        return;
      }
      const left = state.editor?.getText() ?? '';
      const right = loaded.text;
      if (left.trim() === '' || right.trim() === '') {
        say(t('diff.dialog.empty'));
        return;
      }
      say(t('diff.dialog.running'));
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
          lastView = { left, right, differences };
          renderView();
        }
      }
    } finally {
      running = false;
      updateRunState();
    }
  };

  const chooseFile = async (): Promise<void> => {
    const file = d.fileInput.files?.[0];
    d.fileInput.value = '';
    if (file === undefined) {
      return;
    }
    if (file.size > DIFF_MAX_FILE_BYTES) {
      pickedFile = null;
      say(t('diff.source.tooLarge', { name: file.name }));
    } else {
      pickedFile = { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
      say('');
    }
    applyDiffLocale();
    updateRunState();
  };

  d.openBtn.addEventListener('click', () => {
    actions.saveActiveEditorSnapshot();
    say('');
    clearResults();
    renderSource();
    if (!d.dialog.open) {
      d.dialog.showModal();
    }
    d.sourceSelect.focus();
    void actions.loadProjectContext().then((loaded) => {
      project = loaded;
      if (d.dialog.open) {
        renderSource();
      }
    });
  });
  d.sourceSelect.addEventListener('change', () => {
    say('');
    clearResults();
    renderSource();
  });
  d.otherSelect.addEventListener('change', updateRunState);
  d.chooseFileBtn.addEventListener('click', () => d.fileInput.click());
  d.fileInput.addEventListener('change', () => void chooseFile());
  d.viewSelect.addEventListener('change', renderView);
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    diffWorkerClient.cancel();
    d.openBtn.focus();
  });
  d.runBtn.addEventListener('click', () => void run());

  return { applyDiffLocale };
}
