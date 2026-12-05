/** XSD validation dialog wiring: file selection, root schema choice, and the validate action. */
import { baseName } from '../project/projectModel';
import type { ProjectContext } from '../project/projectContext';
import { addValidationScenario, removeScenario, validationScenarios } from '../project/scenarios';
import { isSchemaPath, normalizeSelection } from '../xsd/xsdBundle';
import type { AppContext } from './context';
import { XSD_MAX_FILE_BYTES } from './xsdValidation';

export function bindXsdDialog(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const x = ctx.dom.xsd;
  const { diagSideTabBtn } = ctx.dom;

  const renderFiles = (): void => {
    x.fileList.replaceChildren();
    const paths = [...state.xsdFiles.keys()].sort();
    for (const path of paths) {
      const li = document.createElement('li');
      li.textContent = path;
      x.fileList.appendChild(li);
    }
    const schemas = paths.filter(isSchemaPath);
    x.rootSelect.replaceChildren();
    for (const path of schemas) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = path;
      x.rootSelect.appendChild(opt);
    }
    if (state.xsdRootPath === null || !state.xsdFiles.has(state.xsdRootPath)) {
      state.xsdRootPath = schemas[0] ?? null;
    }
    if (state.xsdRootPath !== null) {
      x.rootSelect.value = state.xsdRootPath;
    }
    x.rootSelect.disabled = schemas.length === 0;
    actions.applyXsdLocale();
  };

  let project: ProjectContext | null = null;

  const say = (text: string): void => {
    x.statusLine.hidden = text === '';
    x.statusLine.textContent = text;
  };

  /** Shows the section matching the schema source and fills the Project controls. */
  const renderSource = (): void => {
    if (project === null) {
      state.xsdSource = 'files';
    }
    x.sourceField.hidden = project === null;
    x.sourceSelect.value = state.xsdSource;
    x.localSection.hidden = state.xsdSource === 'project';
    x.projectSection.hidden = state.xsdSource !== 'project';
    if (project === null) {
      return;
    }
    const schemas = project.paths.filter(isSchemaPath).sort();
    x.projectInfo.textContent = t('xsd.project.info', {
      name: project.projectName,
      schemas: schemas.length,
      catalogs: project.manifest.catalogs.length,
    });
    x.projectRootSelect.replaceChildren();
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = t('xsd.project.rootAuto');
    x.projectRootSelect.appendChild(auto);
    for (const path of schemas) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = path;
      x.projectRootSelect.appendChild(opt);
    }
    if (state.xsdProjectRoot !== null && !schemas.includes(state.xsdProjectRoot)) {
      state.xsdProjectRoot = null;
    }
    x.projectRootSelect.value = state.xsdProjectRoot ?? '';
    const scenarios = validationScenarios(project.manifest);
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
      none.textContent = t('xsd.scenario.none');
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

  const finishRun = (ran: boolean): void => {
    if (ran) {
      x.dialog.close();
      if (!diagSideTabBtn.classList.contains('is-active')) {
        diagSideTabBtn.click();
      }
    }
  };

  const runScenario = async (): Promise<void> => {
    const scenario = project?.manifest.scenarios.find((s) => s.id === x.scenarioSelect.value);
    if (!project || !scenario) {
      return;
    }
    const root = scenario.resources[0];
    if (root === undefined) {
      say(t('xsd.dialog.noRoot'));
      return;
    }
    say(t('xsd.dialog.running'));
    if (!(await actions.openProjectFile(scenario.input))) {
      say(t('xsd.scenario.inputMissing', { path: scenario.input }));
      return;
    }
    finishRun(await actions.runXsdValidation({ rootPath: root }));
  };

  const saveScenario = async (): Promise<void> => {
    const tab = actions.getCurrentTab();
    const binding = state.projectBindings.get(tab.id);
    if (!project || binding === undefined || binding.projectId !== project.projectId) {
      say(t('xsd.scenario.needSaved'));
      return;
    }
    const schemaPath = state.xsdProjectRoot;
    if (schemaPath === null) {
      say(t('xsd.scenario.needRoot'));
      return;
    }
    const name = x.scenarioNameInput.value.trim() || baseName(binding.path);
    const ok = await actions.updateProjectManifest(
      (m) => addValidationScenario(m, { name, input: binding.path, schemaPath }).manifest,
    );
    x.scenarioNameInput.value = '';
    await reloadProject();
    say(ok ? t('xsd.scenario.saved', { name }) : t('xsd.scenario.saveFailed'));
  };

  const deleteScenario = async (): Promise<void> => {
    const id = x.scenarioSelect.value;
    if (id === '') {
      return;
    }
    const ok = await actions.updateProjectManifest((m) => removeScenario(m, id));
    await reloadProject();
    say(ok ? t('xsd.scenario.deleted') : t('xsd.scenario.saveFailed'));
  };

  const addFromInput = async (input: HTMLInputElement): Promise<void> => {
    const picked = [...(input.files ?? [])];
    input.value = '';
    let skipped = 0;
    const selected = [];
    for (const file of picked) {
      if (file.size > XSD_MAX_FILE_BYTES) {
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
      state.xsdFiles.set(path, bytes);
    }
    renderFiles();
    x.statusLine.hidden = skipped === 0;
    x.statusLine.textContent = skipped === 0 ? '' : t('xsd.dialog.skipped', { count: skipped });
  };

  x.openBtn.addEventListener('click', () => {
    renderFiles();
    say('');
    if (!x.dialog.open) {
      x.dialog.showModal();
    }
    void reloadProject();
  });
  x.sourceSelect.addEventListener('change', () => {
    state.xsdSource = x.sourceSelect.value === 'project' ? 'project' : 'files';
    say('');
    renderSource();
  });
  x.projectRootSelect.addEventListener('change', () => {
    state.xsdProjectRoot = x.projectRootSelect.value === '' ? null : x.projectRootSelect.value;
  });
  x.scenarioRunBtn.addEventListener('click', () => void runScenario());
  x.scenarioSaveBtn.addEventListener('click', () => void saveScenario());
  x.scenarioDeleteBtn.addEventListener('click', () => void deleteScenario());
  x.addFilesBtn.addEventListener('click', () => x.filesInput.click());
  x.addFolderBtn.addEventListener('click', () => x.folderInput.click());
  x.filesInput.addEventListener('change', () => void addFromInput(x.filesInput));
  x.folderInput.addEventListener('change', () => void addFromInput(x.folderInput));
  x.clearBtn.addEventListener('click', () => {
    state.xsdFiles.clear();
    state.xsdRootPath = null;
    renderFiles();
  });
  x.rootSelect.addEventListener('change', () => {
    state.xsdRootPath = x.rootSelect.value === '' ? null : x.rootSelect.value;
  });
  x.closeBtn.addEventListener('click', () => x.dialog.close());
  x.dialog.addEventListener('close', () => x.openBtn.focus());

  x.completeUseBtn.addEventListener('click', () => void actions.enableXsdCompletion());
  x.completeOffBtn.addEventListener('click', () => actions.disableXsdCompletion());

  x.validateBtn.addEventListener('click', () => {
    void actions.runXsdValidation().then(finishRun);
  });
}
