/** Save dialog extension: write the edited document back into the current Project. */
import { prepareProjectSavePath } from '../project/savePath';
import { saveBackToProject } from '../project/saveBack';
import { baseName } from '../project/projectModel';
import { findTabById, renameTabFilename, updateTab } from '../tabsModel';
import { transitionDocumentEditState } from '../validationView';
import type { AppActions, AppContext } from './context';

export function createSaveProject(
  ctx: AppContext,
): Pick<AppActions, 'applySaveProjectLocale' | 'prepareSaveProjectField' | 'saveToProject'> {
  const { state, t, actions } = ctx;
  const sp = ctx.dom.saveProject;
  const { saveFilenameInput, saveFilenameLabel, saveErrorBox } = ctx.dom;

  const projectSelected = (): boolean => sp.destSelect.value === 'project';

  const syncLabels = (): void => {
    sp.destLabel.textContent = t('save.destination');
    sp.downloadOption.textContent = t('save.destination.download');
    sp.projectOption.textContent = t('save.destination.project');
    sp.overwriteLabel.textContent = t('save.project.overwrite');
    if (projectSelected()) {
      saveFilenameLabel.textContent = t('save.projectPath');
    }
  };

  const applySaveProjectLocale = (): void => syncLabels();

  /** Called whenever the Save dialog opens; offers the Project destination when one exists. */
  const prepareSaveProjectField = (): void => {
    sp.overwriteRow.hidden = true;
    sp.overwriteCheckbox.checked = false;
    sp.destField.hidden = true;
    sp.destSelect.value = 'download';
    syncLabels();
    void actions.loadProjectContext().then((project) => {
      if (!project) {
        return;
      }
      const binding = state.projectBindings.get(actions.getCurrentTab().id);
      sp.destField.hidden = false;
      if (binding !== undefined && binding.projectId === project.projectId) {
        sp.destSelect.value = 'project';
        saveFilenameInput.value = binding.path;
      }
      syncLabels();
    });
  };

  sp.destSelect.addEventListener('change', () => {
    const tab = actions.getCurrentTab();
    const binding = state.projectBindings.get(tab.id);
    if (projectSelected()) {
      saveFilenameInput.value = binding?.path ?? tab.filename ?? 'untitled.xml';
    } else {
      saveFilenameInput.value = baseName(saveFilenameInput.value) || 'untitled.xml';
      saveFilenameLabel.textContent = t('save.filename');
    }
    sp.overwriteRow.hidden = true;
    sp.overwriteCheckbox.checked = false;
    syncLabels();
  });

  const showError = (text: string): void => {
    saveErrorBox.hidden = false;
    saveErrorBox.textContent = text;
  };

  const saveToProject = async (bytes: Uint8Array, rawPath: string): Promise<boolean> => {
    const project = await actions.loadProjectContext();
    if (!project) {
      showError(t('save.project.noProject'));
      return false;
    }
    const tab = actions.getCurrentTab();
    const path = prepareProjectSavePath(rawPath);
    if (path === null) {
      showError(t('save.project.invalidPath'));
      return false;
    }
    const binding = state.projectBindings.get(tab.id);
    const sameFile =
      binding !== undefined && binding.projectId === project.projectId && binding.path === path;
    const expected = sp.overwriteCheckbox.checked ? undefined : sameFile ? binding.version : '';
    const result = await saveBackToProject(project.fs, path, bytes, expected);
    if (!result.ok) {
      if (result.reason === 'conflict') {
        sp.overwriteRow.hidden = false;
        showError(t('save.project.conflict', { path }));
      } else if (result.reason === 'invalid-path') {
        showError(t('save.project.invalidPath'));
      } else {
        showError(t('save.project.failed', { path }));
      }
      return false;
    }
    state.projectBindings.set(tab.id, {
      projectId: project.projectId,
      path: result.path,
      version: result.version,
    });
    if (findTabById(state.tabsManager, tab.id)) {
      state.tabsManager = renameTabFilename(state.tabsManager, tab.id, baseName(result.path));
      state.tabsManager = updateTab(state.tabsManager, tab.id, (current) => ({
        ...current,
        documentEditState: transitionDocumentEditState(current.documentEditState, {
          type: 'saved-to-project',
        }),
      }));
    }
    actions.renderTabBar();
    await actions.refreshProject();
    return true;
  };

  return { applySaveProjectLocale, prepareSaveProjectField, saveToProject };
}
