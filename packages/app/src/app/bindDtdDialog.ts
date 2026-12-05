/** DTD validation dialog wiring: local .dtd file or Project .dtd choice, and the validate run. */
import {
  DTD_MAX_FILE_BYTES,
  listProjectDtdPaths,
  normalizeDtdFileName,
  resolveSelectedProjectDtdPath,
} from '../dtd/dtdSummary';
import type { ProjectContext } from '../project/projectContext';
import type { AppContext } from './context';

export function bindDtdDialog(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const d = ctx.dom.dtd;
  const { diagSideTabBtn } = ctx.dom;

  let project: ProjectContext | null = null;

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const renderSource = (): void => {
    if (project === null) {
      state.dtdSource = 'files';
    }
    d.sourceField.hidden = project === null;
    d.sourceSelect.value = state.dtdSource;
    d.localSection.hidden = state.dtdSource === 'project';
    d.projectSection.hidden = state.dtdSource !== 'project';
    if (project === null) {
      return;
    }
    const dtds = listProjectDtdPaths(project.paths);
    d.projectInfo.textContent = t('dtd.project.info', {
      name: project.projectName,
      count: dtds.length,
    });
    d.projectSelect.replaceChildren();
    for (const path of dtds) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = path;
      d.projectSelect.appendChild(opt);
    }
    state.dtdProjectPath = resolveSelectedProjectDtdPath(state.dtdProjectPath, dtds);
    if (dtds.length === 0) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = t('dtd.project.noFiles');
      d.projectSelect.appendChild(none);
    } else if (state.dtdProjectPath !== null) {
      d.projectSelect.value = state.dtdProjectPath;
    }
    d.projectSelect.disabled = dtds.length === 0;
  };

  const reloadProject = async (): Promise<void> => {
    project = await actions.loadProjectContext();
    renderSource();
  };

  const finishRun = (ran: boolean): void => {
    if (ran) {
      d.dialog.close();
      if (!diagSideTabBtn.classList.contains('is-active')) {
        diagSideTabBtn.click();
      }
    }
  };

  const chooseSingleFile = async (): Promise<void> => {
    const file = d.fileInput.files?.[0];
    d.fileInput.value = '';
    if (!file) {
      return;
    }
    if (file.size > DTD_MAX_FILE_BYTES) {
      say(t('dtd.dialog.tooLarge'));
      return;
    }
    const name = normalizeDtdFileName(file.name);
    if (name === null) {
      say(t('dtd.dialog.invalidPath'));
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > DTD_MAX_FILE_BYTES) {
      say(t('dtd.dialog.tooLarge'));
      return;
    }
    state.dtdFile = { name, bytes };
    actions.applyDtdLocale();
    say('');
  };

  d.openBtn.addEventListener('click', () => {
    actions.applyDtdLocale();
    say('');
    if (!d.dialog.open) {
      d.dialog.showModal();
    }
    if (!d.sourceField.hidden) {
      d.sourceSelect.focus();
    } else {
      d.chooseFileBtn.focus();
    }
    void reloadProject();
  });

  d.sourceSelect.addEventListener('change', () => {
    state.dtdSource = d.sourceSelect.value === 'project' ? 'project' : 'files';
    say('');
    renderSource();
  });

  d.projectSelect.addEventListener('change', () => {
    state.dtdProjectPath = d.projectSelect.value === '' ? null : d.projectSelect.value;
    say('');
  });

  d.chooseFileBtn.addEventListener('click', () => d.fileInput.click());
  d.fileInput.addEventListener('change', () => void chooseSingleFile());
  d.clearBtn.addEventListener('click', () => {
    state.dtdFile = null;
    actions.applyDtdLocale();
    say('');
  });

  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    ctx.clients.dtdWorkerClient.cancel();
    d.openBtn.focus();
  });

  d.validateBtn.addEventListener('click', () => {
    void actions.runDtdValidation().then(finishRun);
  });
}
