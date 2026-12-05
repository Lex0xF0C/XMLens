/** XSD validation controller: per-tab results, locale text, and the validate run itself. */
import type { Diagnostic } from '@xmlens/core';
import { BUNDLE_HARD_LIMITS } from '@xmlens/project';
import { detectProjectSchema } from '../xsd/schemaDetect';
import {
  buildProjectXsdBundle,
  buildXsdBundle,
  createProjectResolver,
  isCatalogPath,
  isSchemaPath,
  type BuildXsdBundleResult,
} from '../xsd/xsdBundle';
import type { XsdRunOutcome } from '../xsd/xsdSummary';
import type { AppActions, AppContext } from './context';

export interface XsdTabResult {
  readonly outcome: XsdRunOutcome;
  readonly diagnostics: readonly Diagnostic[];
}

export function createXsdValidation(
  ctx: AppContext,
): Pick<AppActions, 'applyXsdLocale' | 'clearXsdResultForTab' | 'runXsdValidation'> {
  const { state, t, actions } = ctx;
  const x = ctx.dom.xsd;
  const { xsdWorkerClient } = ctx.clients;

  const applyXsdLocale = (): void => {
    x.openBtn.textContent = t('toolbar.xsd');
    x.title.textContent = t('xsd.dialog.title');
    x.intro.textContent = t('xsd.dialog.intro');
    x.addFilesBtn.textContent = t('xsd.dialog.addFiles');
    x.addFolderBtn.textContent = t('xsd.dialog.addFolder');
    x.clearBtn.textContent = t('xsd.dialog.clear');
    x.fileList.setAttribute('aria-label', t('xsd.dialog.filesLabel'));
    x.catalogNote.textContent = t('xsd.dialog.catalogNote');
    x.rootLabel.textContent = t('xsd.dialog.rootLabel');
    x.closeBtn.textContent = t('xsd.dialog.close');
    x.sourceLabel.textContent = t('xsd.source.label');
    x.sourceFilesOption.textContent = t('xsd.source.files');
    x.sourceProjectOption.textContent = t('xsd.source.project');
    x.projectRootLabel.textContent = t('xsd.project.rootLabel');
    x.projectRootHint.textContent = t('xsd.project.rootHint');
    x.scenarioLabel.textContent = t('xsd.scenario.label');
    x.scenarioRunBtn.textContent = t('xsd.scenario.run');
    x.scenarioDeleteBtn.textContent = t('xsd.scenario.delete');
    x.scenarioNameLabel.textContent = t('xsd.scenario.nameLabel');
    x.scenarioSaveBtn.textContent = t('xsd.scenario.save');
    x.validateBtn.textContent = t('xsd.dialog.validate');
    const files = [...state.xsdFiles.keys()];
    const schemas = files.filter(isSchemaPath).length;
    const catalogs = files.filter(isCatalogPath).length;
    x.fileCount.textContent =
      files.length === 0
        ? t('xsd.dialog.noFiles')
        : t('xsd.dialog.fileCount', { count: files.length, schemas, catalogs });
  };

  const clearXsdResultForTab = (tabId: string): void => {
    state.xsdRunSeq.set(tabId, (state.xsdRunSeq.get(tabId) ?? 0) + 1);
    if (state.xsdResults.delete(tabId) && tabId === state.tabsManager.activeTabId) {
      actions.updateStatusViews();
    }
  };

  const setStatus = (text: string): void => {
    x.statusLine.hidden = text === '';
    x.statusLine.textContent = text;
  };

  /**
   * Validates the active tab against the selected schema set; returns whether it ran. A `run`
   * argument (used by scenarios) forces the Project source with that root schema.
   */
  const runXsdValidation = async (run?: { readonly rootPath: string }): Promise<boolean> => {
    actions.saveActiveEditorSnapshot();
    const tab = actions.getCurrentTab();
    const text = state.editor?.getText() ?? '';
    if (text.trim() === '') {
      setStatus(t('xsd.dialog.empty'));
      return false;
    }
    let build: () => Promise<BuildXsdBundleResult>;
    if (run !== undefined || state.xsdSource === 'project') {
      const project = await actions.loadProjectContext();
      if (!project) {
        setStatus(t('xsd.dialog.noProject'));
        return false;
      }
      let projectRoot = run?.rootPath ?? state.xsdProjectRoot;
      if (projectRoot === null) {
        // No root chosen: follow the document's own xsi:schemaLocation / xml-model pointer.
        const binding = state.projectBindings.get(tab.id);
        const { resolver } = await createProjectResolver(
          project.fs,
          project.manifest,
          project.paths,
        );
        const found = detectProjectSchema(
          text,
          binding !== undefined && binding.projectId === project.projectId ? binding.path : null,
          resolver,
          new Set(project.paths),
        );
        if (!found) {
          setStatus(t('xsd.dialog.detectNone'));
          return false;
        }
        projectRoot = found.path;
      }
      if (!project.paths.includes(projectRoot)) {
        setStatus(t('xsd.dialog.rootMissing', { path: projectRoot }));
        return false;
      }
      const rootInProject = projectRoot;
      build = () =>
        buildProjectXsdBundle(project.fs, project.manifest, project.paths, rootInProject);
    } else {
      const rootPath = state.xsdRootPath;
      if (rootPath === null || !state.xsdFiles.has(rootPath)) {
        setStatus(t('xsd.dialog.noRoot'));
        return false;
      }
      build = () => buildXsdBundle(state.xsdFiles, rootPath);
    }
    setStatus(t('xsd.dialog.running'));
    x.validateBtn.disabled = true;
    const seq = (state.xsdRunSeq.get(tab.id) ?? 0) + 1;
    state.xsdRunSeq.set(tab.id, seq);
    try {
      let result: XsdTabResult;
      const built = await build();
      if (!built.ok) {
        result = { outcome: 'schema-error', diagnostics: built.diagnostics };
      } else {
        const outcome = await xsdWorkerClient.validate(
          built.bundle,
          new TextEncoder().encode(text),
          `untitled:${tab.id}`,
        );
        if (outcome.status === 'cancelled') {
          return false;
        }
        if (outcome.status === 'ok') {
          result = {
            outcome: outcome.result.outcome,
            diagnostics: [...built.diagnostics, ...outcome.result.diagnostics],
          };
        } else if (outcome.status === 'timeout') {
          result = {
            outcome: 'timeout',
            diagnostics: [
              ...built.diagnostics,
              {
                severity: 'error',
                code: 'XSD_TIMEOUT',
                messageKey: 'diagnostics.xsd.timeout',
                source: 'xsd',
              },
            ],
          };
        } else {
          result = {
            outcome: 'engine-error',
            diagnostics: [
              ...built.diagnostics,
              {
                severity: 'error',
                code: 'VALIDATION_ENGINE_ERROR',
                messageKey: 'diagnostics.xsd.engineError',
                params: { detail: outcome.message },
                source: 'xsd',
              },
            ],
          };
        }
      }
      if (state.xsdRunSeq.get(tab.id) !== seq) {
        return false; // The document changed or a newer run started meanwhile.
      }
      state.xsdResults.set(tab.id, result);
      setStatus('');
      if (tab.id === state.tabsManager.activeTabId) {
        actions.updateStatusViews();
      }
      return true;
    } finally {
      x.validateBtn.disabled = false;
    }
  };

  return { applyXsdLocale, clearXsdResultForTab, runXsdValidation };
}

/** Largest single selected file accepted (matches the bundle builder's per-file hard limit). */
export const XSD_MAX_FILE_BYTES = BUNDLE_HARD_LIMITS.maxBytesPerFile;
