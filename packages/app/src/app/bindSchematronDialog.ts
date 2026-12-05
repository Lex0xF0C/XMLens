/** Schematron dialog wiring: local schema file or Project schema choice, phase choice, and the run. */
import {
  listProjectSchematronPaths,
  normalizeSchematronFileName,
  readSchematronPhases,
  resolveSelectedPhase,
  resolveSelectedProjectSchematronPath,
  SCHEMATRON_MAX_FILE_BYTES,
} from '../schematron/schematronSummary';
import { addSchematronScenario, removeScenario, schematronScenarios } from '../project/scenarios';
import { triggerBlobDownload } from '../saveXml';
import type { ProjectContext } from '../project/projectContext';
import type { AppContext } from './context';

export function bindSchematronDialog(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const d = ctx.dom.schematron;
  const { diagSideTabBtn } = ctx.dom;

  let project: ProjectContext | null = null;
  let phaseRefreshSeq = 0;

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const addOption = (select: HTMLSelectElement, value: string, label: string): void => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    select.appendChild(opt);
  };

  /** Rebuilds the phase choices from the currently selected schema (when readable). */
  const refreshPhases = async (): Promise<void> => {
    const seq = ++phaseRefreshSeq;
    let bytes: Uint8Array | null = null;
    if (state.schematronSource === 'project') {
      const path = state.schematronProjectPath;
      if (project !== null && path !== null && project.paths.includes(path)) {
        const read = await project.fs.read(path);
        bytes = read.ok && read.bytes.byteLength <= SCHEMATRON_MAX_FILE_BYTES ? read.bytes : null;
      }
    } else {
      bytes = state.schematronFile?.bytes ?? null;
    }
    if (seq !== phaseRefreshSeq) {
      return;
    }
    const choices = bytes === null ? null : readSchematronPhases(bytes);
    state.schematronPhase = resolveSelectedPhase(state.schematronPhase, choices);
    d.phaseSelect.replaceChildren();
    addOption(d.phaseSelect, '', t('schematron.phase.default'));
    addOption(d.phaseSelect, '#ALL', t('schematron.phase.all'));
    for (const id of choices?.phases ?? []) {
      addOption(d.phaseSelect, id, id);
    }
    if (state.schematronPhase === '#ALL' || choices?.phases.includes(state.schematronPhase)) {
      d.phaseSelect.value = state.schematronPhase;
    } else {
      state.schematronPhase = '';
      d.phaseSelect.value = '';
    }
  };

  const renderSource = (): void => {
    if (project === null) {
      state.schematronSource = 'files';
    }
    d.sourceField.hidden = project === null;
    d.sourceSelect.value = state.schematronSource;
    d.localSection.hidden = state.schematronSource === 'project';
    d.projectSection.hidden = state.schematronSource !== 'project';
    if (project !== null) {
      const schemas = listProjectSchematronPaths(project.paths);
      d.projectInfo.textContent = t('schematron.project.info', {
        name: project.projectName,
        count: schemas.length,
      });
      d.projectSelect.replaceChildren();
      for (const path of schemas) {
        addOption(d.projectSelect, path, path);
      }
      state.schematronProjectPath = resolveSelectedProjectSchematronPath(
        state.schematronProjectPath,
        schemas,
      );
      if (schemas.length === 0) {
        addOption(d.projectSelect, '', t('schematron.project.noFiles'));
      } else if (state.schematronProjectPath !== null) {
        d.projectSelect.value = state.schematronProjectPath;
      }
      d.projectSelect.disabled = schemas.length === 0;
    }
    const scenarios = project === null ? [] : schematronScenarios(project.manifest);
    d.scenarioSelect.replaceChildren();
    for (const scenario of scenarios) {
      addOption(d.scenarioSelect, scenario.id, `${scenario.name} (${scenario.input})`);
    }
    if (scenarios.length === 0) {
      addOption(d.scenarioSelect, '', t('schematron.scenario.none'));
    }
    d.scenarioSelect.disabled = scenarios.length === 0;
    d.scenarioRunBtn.disabled = scenarios.length === 0;
    d.scenarioDeleteBtn.disabled = scenarios.length === 0;
    void refreshPhases();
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

  const runScenario = async (): Promise<void> => {
    const scenario = project?.manifest.scenarios.find((s) => s.id === d.scenarioSelect.value);
    const schemaPath = scenario?.resources[0];
    if (!project || !scenario || schemaPath === undefined) {
      return;
    }
    say(t('schematron.dialog.running'));
    if (!(await actions.openProjectFile(scenario.input))) {
      say(t('schematron.scenario.inputMissing', { path: scenario.input }));
      return;
    }
    finishRun(
      await actions.runSchematronValidation({ schemaPath, phase: scenario.params['phase'] ?? '' }),
    );
  };

  const saveScenario = async (): Promise<void> => {
    const tab = actions.getCurrentTab();
    const binding = state.projectBindings.get(tab.id);
    if (!project || binding === undefined || binding.projectId !== project.projectId) {
      say(t('schematron.scenario.needSaved'));
      return;
    }
    const schemaPath = state.schematronProjectPath;
    if (state.schematronSource !== 'project' || schemaPath === null) {
      say(t('schematron.scenario.needSchema'));
      return;
    }
    const baseName = binding.path.slice(binding.path.lastIndexOf('/') + 1);
    const name = d.scenarioNameInput.value.trim() || baseName;
    const phase = state.schematronPhase;
    const ok = await actions.updateProjectManifest(
      (m) => addSchematronScenario(m, { name, input: binding.path, schemaPath, phase }).manifest,
    );
    d.scenarioNameInput.value = '';
    await reloadProject();
    say(ok ? t('schematron.scenario.saved', { name }) : t('schematron.scenario.saveFailed'));
  };

  const deleteScenario = async (): Promise<void> => {
    const id = d.scenarioSelect.value;
    if (id === '') {
      return;
    }
    const ok = await actions.updateProjectManifest((m) => removeScenario(m, id));
    await reloadProject();
    say(ok ? t('schematron.scenario.deleted') : t('schematron.scenario.saveFailed'));
  };

  const chooseSingleFile = async (): Promise<void> => {
    const file = d.fileInput.files?.[0];
    d.fileInput.value = '';
    if (!file) {
      return;
    }
    if (file.size > SCHEMATRON_MAX_FILE_BYTES) {
      say(t('schematron.dialog.tooLarge'));
      return;
    }
    const name = normalizeSchematronFileName(file.name);
    if (name === null) {
      say(t('schematron.dialog.invalidPath'));
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > SCHEMATRON_MAX_FILE_BYTES) {
      say(t('schematron.dialog.tooLarge'));
      return;
    }
    state.schematronFile = { name, bytes };
    actions.applySchematronLocale();
    say('');
    void refreshPhases();
  };

  d.openBtn.addEventListener('click', () => {
    actions.applySchematronLocale();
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
    state.schematronSource = d.sourceSelect.value === 'project' ? 'project' : 'files';
    say('');
    renderSource();
  });

  d.projectSelect.addEventListener('change', () => {
    state.schematronProjectPath = d.projectSelect.value === '' ? null : d.projectSelect.value;
    say('');
    void refreshPhases();
  });

  d.phaseSelect.addEventListener('change', () => {
    state.schematronPhase = d.phaseSelect.value;
  });

  d.chooseFileBtn.addEventListener('click', () => d.fileInput.click());
  d.fileInput.addEventListener('change', () => void chooseSingleFile());
  d.clearBtn.addEventListener('click', () => {
    state.schematronFile = null;
    actions.applySchematronLocale();
    say('');
    void refreshPhases();
  });

  d.scenarioRunBtn.addEventListener('click', () => void runScenario());
  d.scenarioSaveBtn.addEventListener('click', () => void saveScenario());
  d.scenarioDeleteBtn.addEventListener('click', () => void deleteScenario());

  d.exportSvrlBtn.addEventListener('click', () => {
    const svrl = state.schematronResults.get(state.tabsManager.activeTabId)?.svrl;
    if (svrl === undefined) {
      return;
    }
    triggerBlobDownload(
      new TextEncoder().encode(svrl),
      'validation-report.svrl',
      'application/xml',
    );
  });

  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    ctx.clients.schematronWorkerClient.cancel();
    d.openBtn.focus();
  });

  d.validateBtn.addEventListener('click', () => {
    void actions.runSchematronValidation().then(finishRun);
  });
}
