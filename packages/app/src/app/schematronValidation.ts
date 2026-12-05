/** Schematron validation controller: per-tab results, locale text, and the validate run itself. */
import {
  mapSchematronCallResult,
  SCHEMATRON_MAX_FILE_BYTES,
} from '../schematron/schematronSummary';
import type { AppActions, AppContext } from './context';

export function createSchematronValidation(
  ctx: AppContext,
): Pick<
  AppActions,
  'applySchematronLocale' | 'clearSchematronResultForTab' | 'runSchematronValidation'
> {
  const { state, t, actions } = ctx;
  const d = ctx.dom.schematron;
  const { schematronWorkerClient } = ctx.clients;
  let running = false;
  let runningTabId: string | null = null;

  const applySchematronLocale = (): void => {
    d.openBtn.textContent = t('toolbar.schematron');
    d.title.textContent = t('schematron.dialog.title');
    d.intro.textContent = t('schematron.dialog.intro');
    d.limitNote.textContent = t('schematron.dialog.limitNote');
    d.sourceLabel.textContent = t('schematron.source.label');
    d.sourceFilesOption.textContent = t('schematron.source.files');
    d.sourceProjectOption.textContent = t('schematron.source.project');
    d.chooseFileBtn.textContent = t('schematron.dialog.chooseFile');
    d.clearBtn.textContent = t('schematron.dialog.clear');
    d.projectSelectLabel.textContent = t('schematron.project.selectLabel');
    d.phaseLabel.textContent = t('schematron.phase.label');
    d.closeBtn.textContent = t('schematron.dialog.close');
    d.validateBtn.textContent = t('schematron.dialog.validate');
    d.fileSummary.textContent =
      state.schematronFile === null
        ? t('schematron.dialog.noFile')
        : t('schematron.dialog.selectedFile', { name: state.schematronFile.name });
  };

  const clearSchematronResultForTab = (tabId: string): void => {
    state.schematronRunSeq.set(tabId, (state.schematronRunSeq.get(tabId) ?? 0) + 1);
    if (runningTabId === tabId) {
      schematronWorkerClient.cancel();
    }
    if (state.schematronResults.delete(tabId) && tabId === state.tabsManager.activeTabId) {
      actions.updateStatusViews();
    }
  };

  const setStatus = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  /**
   * Validates the active tab against the chosen Schematron schema (local selection or Project file);
   * returns whether a result was produced. Prevents concurrent double execution while in flight.
   */
  const runSchematronValidation = async (): Promise<boolean> => {
    if (running) {
      return false;
    }
    actions.saveActiveEditorSnapshot();
    const tab = actions.getCurrentTab();
    const text = state.editor?.getText() ?? '';
    if (text.trim() === '') {
      setStatus(t('schematron.dialog.empty'));
      return false;
    }

    running = true;
    d.validateBtn.disabled = true;
    try {
      let schemaBytes: Uint8Array;

      if (state.schematronSource === 'project') {
        const project = await actions.loadProjectContext();
        if (!project) {
          setStatus(t('schematron.dialog.noProject'));
          return false;
        }
        const projectPath = state.schematronProjectPath;
        if (projectPath === null) {
          setStatus(t('schematron.dialog.noProjectSchema'));
          return false;
        }
        if (!project.paths.includes(projectPath)) {
          setStatus(t('schematron.dialog.schemaMissing', { path: projectPath }));
          return false;
        }
        const read = await project.fs.read(projectPath);
        if (!read.ok) {
          setStatus(t('schematron.dialog.readFailed', { path: projectPath }));
          return false;
        }
        if (read.bytes.byteLength > SCHEMATRON_MAX_FILE_BYTES) {
          setStatus(t('schematron.dialog.tooLarge'));
          return false;
        }
        schemaBytes = read.bytes;
      } else {
        if (state.schematronFile === null) {
          setStatus(t('schematron.dialog.noSchema'));
          return false;
        }
        schemaBytes = state.schematronFile.bytes;
      }

      runningTabId = tab.id;
      setStatus(t('schematron.dialog.running'));
      const seq = (state.schematronRunSeq.get(tab.id) ?? 0) + 1;
      state.schematronRunSeq.set(tab.id, seq);
      const phase = state.schematronPhase;

      const call = await schematronWorkerClient.validate(
        schemaBytes,
        new TextEncoder().encode(text),
        phase,
      );
      const mapped = mapSchematronCallResult(call, phase);
      if (mapped === null) {
        return false;
      }
      if (state.schematronRunSeq.get(tab.id) !== seq) {
        return false; // The document changed or tab closed meanwhile.
      }
      state.schematronResults.set(tab.id, mapped);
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

  return { applySchematronLocale, clearSchematronResultForTab, runSchematronValidation };
}
