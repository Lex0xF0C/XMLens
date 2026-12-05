/** DTD validation controller: per-tab results, locale text, and the validate run itself. */
import { DTD_MAX_FILE_BYTES, mapDtdCallResult } from '../dtd/dtdSummary';
import type { AppActions, AppContext } from './context';

export function createDtdValidation(
  ctx: AppContext,
): Pick<AppActions, 'applyDtdLocale' | 'clearDtdResultForTab' | 'runDtdValidation'> {
  const { state, t, actions } = ctx;
  const d = ctx.dom.dtd;
  const { dtdWorkerClient } = ctx.clients;
  let running = false;
  let runningTabId: string | null = null;

  const applyDtdLocale = (): void => {
    d.openBtn.textContent = t('toolbar.dtd');
    d.title.textContent = t('dtd.dialog.title');
    d.intro.textContent = t('dtd.dialog.intro');
    d.limitNote.textContent = t('dtd.dialog.limitNote');
    d.sourceLabel.textContent = t('dtd.source.label');
    d.sourceFilesOption.textContent = t('dtd.source.files');
    d.sourceProjectOption.textContent = t('dtd.source.project');
    d.chooseFileBtn.textContent = t('dtd.dialog.chooseFile');
    d.clearBtn.textContent = t('dtd.dialog.clear');
    d.projectSelectLabel.textContent = t('dtd.project.selectLabel');
    d.closeBtn.textContent = t('dtd.dialog.close');
    d.validateBtn.textContent = t('dtd.dialog.validate');
    d.fileSummary.textContent =
      state.dtdFile === null
        ? t('dtd.dialog.noFile')
        : t('dtd.dialog.selectedFile', { name: state.dtdFile.name });
  };

  const clearDtdResultForTab = (tabId: string): void => {
    state.dtdRunSeq.set(tabId, (state.dtdRunSeq.get(tabId) ?? 0) + 1);
    if (runningTabId === tabId) {
      dtdWorkerClient.cancel();
    }
    if (state.dtdResults.delete(tabId) && tabId === state.tabsManager.activeTabId) {
      actions.updateStatusViews();
    }
  };

  const setStatus = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  /**
   * Validates the active tab against the chosen `.dtd` file (local selection or Project file);
   * returns whether a result was produced. Prevents concurrent double execution while in flight.
   */
  const runDtdValidation = async (): Promise<boolean> => {
    if (running) {
      return false;
    }
    actions.saveActiveEditorSnapshot();
    const tab = actions.getCurrentTab();
    const text = state.editor?.getText() ?? '';
    if (text.trim() === '') {
      setStatus(t('dtd.dialog.empty'));
      return false;
    }

    running = true;
    d.validateBtn.disabled = true;
    try {
      let dtdBytes: Uint8Array;
      let dtdUri: string;

      if (state.dtdSource === 'project') {
        const project = await actions.loadProjectContext();
        if (!project) {
          setStatus(t('dtd.dialog.noProject'));
          return false;
        }
        const projectPath = state.dtdProjectPath;
        if (projectPath === null) {
          setStatus(t('dtd.dialog.noProjectDtd'));
          return false;
        }
        if (!project.paths.includes(projectPath)) {
          setStatus(t('dtd.dialog.dtdMissing', { path: projectPath }));
          return false;
        }
        const read = await project.fs.read(projectPath);
        if (!read.ok) {
          setStatus(t('dtd.dialog.readFailed', { path: projectPath }));
          return false;
        }
        if (read.bytes.byteLength > DTD_MAX_FILE_BYTES) {
          setStatus(t('dtd.dialog.tooLarge'));
          return false;
        }
        dtdBytes = read.bytes;
        dtdUri = `project:/${projectPath}`;
      } else {
        if (state.dtdFile === null) {
          setStatus(t('dtd.dialog.noDtd'));
          return false;
        }
        dtdBytes = state.dtdFile.bytes;
        dtdUri = state.dtdFile.name;
      }

      runningTabId = tab.id;
      setStatus(t('dtd.dialog.running'));
      const seq = (state.dtdRunSeq.get(tab.id) ?? 0) + 1;
      state.dtdRunSeq.set(tab.id, seq);

      const call = await dtdWorkerClient.validate(
        dtdBytes,
        new TextEncoder().encode(text),
        `untitled:${tab.id}`,
        dtdUri,
      );
      const mapped = mapDtdCallResult(call);
      if (mapped === null) {
        return false;
      }
      if (state.dtdRunSeq.get(tab.id) !== seq) {
        return false; // The document changed or tab closed meanwhile.
      }
      state.dtdResults.set(tab.id, mapped);
      setStatus('');
      if (tab.id === state.tabsManager.activeTabId) {
        actions.updateStatusViews();
      }
      return true;
    } finally {
      running = false;
      runningTabId = null;
      d.validateBtn.disabled = false;
    }
  };

  return { applyDtdLocale, clearDtdResultForTab, runDtdValidation };
}
