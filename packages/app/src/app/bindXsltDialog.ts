/** XSLT dialog wiring: stylesheet files or Project choice, parameters, and the run. */
import type { ProjectContext } from '../project/projectContext';
import {
  addTransformationScenario,
  removeScenario,
  transformationScenarios,
} from '../project/scenarios';
import { baseName } from '../project/projectModel';
import { normalizeSelection } from '../xsd/xsdBundle';
import {
  isStylesheetPath,
  listProjectStylesheetPaths,
  parseXsltParams,
  resolveSelectedPath,
  XSLT_MAX_FILE_BYTES,
} from '../xslt/xsltSummary';
import type { AppContext } from './context';
import { isXsltSupportedHere } from './xsltTransform';

export function bindXsltDialog(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const x = ctx.dom.xslt;

  let project: ProjectContext | null = null;

  const say = (text: string): void => {
    x.statusLine.hidden = text === '';
    x.statusLine.textContent = text;
  };

  const renderFiles = (): void => {
    x.fileList.replaceChildren();
    const paths = [...state.xsltFiles.keys()].sort();
    for (const path of paths) {
      const li = document.createElement('li');
      li.textContent = path;
      x.fileList.appendChild(li);
    }
    const sheets = paths.filter(isStylesheetPath);
    x.rootSelect.replaceChildren();
    for (const path of sheets) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = path;
      x.rootSelect.appendChild(opt);
    }
    state.xsltRootPath = resolveSelectedPath(state.xsltRootPath, sheets);
    if (state.xsltRootPath !== null) {
      x.rootSelect.value = state.xsltRootPath;
    }
    x.rootSelect.disabled = sheets.length === 0;
    actions.applyXsltLocale();
  };

  const renderSource = (): void => {
    if (project === null) {
      state.xsltSource = 'files';
    }
    x.sourceField.hidden = project === null;
    x.sourceSelect.value = state.xsltSource;
    x.localSection.hidden = state.xsltSource === 'project';
    x.projectSection.hidden = state.xsltSource !== 'project';
    if (project === null) {
      return;
    }
    const sheets = listProjectStylesheetPaths(project.paths);
    x.projectInfo.textContent = t('xslt.project.info', {
      name: project.projectName,
      count: sheets.length,
    });
    x.projectSelect.replaceChildren();
    for (const path of sheets) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = path;
      x.projectSelect.appendChild(opt);
    }
    state.xsltProjectPath = resolveSelectedPath(state.xsltProjectPath, sheets);
    if (sheets.length === 0) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = t('xslt.project.noFiles');
      x.projectSelect.appendChild(none);
    } else if (state.xsltProjectPath !== null) {
      x.projectSelect.value = state.xsltProjectPath;
    }
    x.projectSelect.disabled = sheets.length === 0;
    const scenarios = transformationScenarios(project.manifest);
    x.scenarioSelect.replaceChildren();
    for (const scenario of scenarios) {
      const opt = document.createElement('option');
      opt.value = scenario.id;
      opt.textContent = `${scenario.name} (${scenario.input})`;
      x.scenarioSelect.appendChild(opt);
    }
    if (scenarios.length === 0) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = t('xslt.scenario.none');
      x.scenarioSelect.appendChild(none);
    }
    x.scenarioSelect.disabled = scenarios.length === 0;
    x.scenarioRunBtn.disabled = scenarios.length === 0;
    x.scenarioDeleteBtn.disabled = scenarios.length === 0;
  };

  const reloadProject = async (): Promise<void> => {
    project = await actions.loadProjectContext();
    renderSource();
  };

  const runScenario = async (): Promise<void> => {
    const scenario = project?.manifest.scenarios.find((sc) => sc.id === x.scenarioSelect.value);
    const stylesheetPath = scenario?.resources[0];
    if (!project || !scenario || stylesheetPath === undefined) {
      return;
    }
    say(t('xslt.dialog.running'));
    if (!(await actions.openProjectFile(scenario.input))) {
      say(t('xslt.scenario.inputMissing', { path: scenario.input }));
      return;
    }
    if (await actions.runXsltTransform({ stylesheetPath, params: scenario.params })) {
      x.dialog.close();
    }
  };

  const saveScenario = async (): Promise<void> => {
    const tab = actions.getCurrentTab();
    const binding = state.projectBindings.get(tab.id);
    if (!project || binding === undefined || binding.projectId !== project.projectId) {
      say(t('xslt.scenario.needSaved'));
      return;
    }
    const stylesheetPath = state.xsltProjectPath;
    if (state.xsltSource !== 'project' || stylesheetPath === null) {
      say(t('xslt.scenario.needStylesheet'));
      return;
    }
    const parsed = parseXsltParams(x.paramsInput.value);
    if (parsed.invalidLines.length > 0) {
      say(t('xslt.params.invalid', { lines: parsed.invalidLines.join(', ') }));
      return;
    }
    const name = x.scenarioNameInput.value.trim() || baseName(binding.path);
    const ok = await actions.updateProjectManifest(
      (m) =>
        addTransformationScenario(m, {
          name,
          input: binding.path,
          stylesheetPath,
          params: parsed.params,
        }).manifest,
    );
    x.scenarioNameInput.value = '';
    await reloadProject();
    say(ok ? t('xslt.scenario.saved', { name }) : t('xslt.scenario.saveFailed'));
  };

  const deleteScenario = async (): Promise<void> => {
    const id = x.scenarioSelect.value;
    if (id === '') {
      return;
    }
    const ok = await actions.updateProjectManifest((m) => removeScenario(m, id));
    await reloadProject();
    say(ok ? t('xslt.scenario.deleted') : t('xslt.scenario.saveFailed'));
  };

  const addFromInput = async (input: HTMLInputElement): Promise<void> => {
    const picked = [...(input.files ?? [])];
    input.value = '';
    let skipped = 0;
    const selected = [];
    for (const file of picked) {
      if (file.size > XSLT_MAX_FILE_BYTES) {
        skipped += 1;
        continue;
      }
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      selected.push({
        path: rel !== undefined && rel !== '' ? rel : file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    }
    for (const [path, bytes] of normalizeSelection(selected)) {
      state.xsltFiles.set(path, bytes);
    }
    renderFiles();
    say(skipped === 0 ? '' : t('xslt.dialog.skipped', { count: skipped }));
  };

  x.openBtn.addEventListener('click', () => {
    renderFiles();
    say('');
    x.diagnosticsList.replaceChildren();
    x.diagnosticsList.hidden = true;
    x.runBtn.disabled = !isXsltSupportedHere();
    if (!x.dialog.open) {
      x.dialog.showModal();
    }
    x.addFilesBtn.focus();
    void reloadProject();
  });
  x.sourceSelect.addEventListener('change', () => {
    state.xsltSource = x.sourceSelect.value === 'project' ? 'project' : 'files';
    say('');
    renderSource();
  });
  x.rootSelect.addEventListener('change', () => {
    state.xsltRootPath = x.rootSelect.value === '' ? null : x.rootSelect.value;
  });
  x.projectSelect.addEventListener('change', () => {
    state.xsltProjectPath = x.projectSelect.value === '' ? null : x.projectSelect.value;
    say('');
  });
  x.addFilesBtn.addEventListener('click', () => x.filesInput.click());
  x.addFolderBtn.addEventListener('click', () => x.folderInput.click());
  x.filesInput.addEventListener('change', () => void addFromInput(x.filesInput));
  x.folderInput.addEventListener('change', () => void addFromInput(x.folderInput));
  x.clearBtn.addEventListener('click', () => {
    state.xsltFiles.clear();
    state.xsltRootPath = null;
    renderFiles();
    say('');
  });
  x.scenarioRunBtn.addEventListener('click', () => void runScenario());
  x.scenarioSaveBtn.addEventListener('click', () => void saveScenario());
  x.scenarioDeleteBtn.addEventListener('click', () => void deleteScenario());
  x.closeBtn.addEventListener('click', () => x.dialog.close());
  x.dialog.addEventListener('close', () => {
    ctx.clients.xsltWorkerClient.cancel();
    x.openBtn.focus();
  });
  x.runBtn.addEventListener('click', () => {
    void actions.runXsltTransform().then((opened) => {
      if (opened) {
        x.dialog.close();
      }
    });
  });
}
