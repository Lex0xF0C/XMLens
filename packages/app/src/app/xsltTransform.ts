/** XSLT 1.0 transformation controller: locale text, the run itself, and the result tab. */
import { formatMessage } from '@xmlens/core';
import { buildProjectXsdBundle, buildXsdBundle, type BuildXsdBundleResult } from '../xsd/xsdBundle';
import { updateTab } from '../tabsModel';
import { transitionDocumentEditState } from '../validationView';
import {
  isStylesheetPath,
  mapXsltCallResult,
  outputFileName,
  parseXsltParams,
  type XsltRunOutcome,
} from '../xslt/xsltSummary';
import { CATALOGS } from './catalogs';
import type { AppActions, AppContext } from './context';

/** JSPI (`WebAssembly.Suspending`) is the browser floor of the engine (`ADR-0019`). */
export function isXsltSupportedHere(): boolean {
  return (
    typeof WebAssembly !== 'undefined' &&
    typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function'
  );
}

function resultKey(outcome: XsltRunOutcome) {
  switch (outcome) {
    case 'ok':
      return 'xslt.result.ok';
    case 'stylesheet-error':
      return 'xslt.result.stylesheetError';
    case 'transform-error':
      return 'xslt.result.transformError';
    case 'source-error':
      return 'xslt.result.sourceError';
    case 'unsupported':
      return 'xslt.result.unsupported';
    case 'engine-error':
      return 'xslt.result.engineError';
    case 'timeout':
      return 'xslt.result.timeout';
  }
}

export function createXsltTransform(
  ctx: AppContext,
): Pick<AppActions, 'applyXsltLocale' | 'runXsltTransform'> {
  const { state, t, actions } = ctx;
  const x = ctx.dom.xslt;
  const { xsltWorkerClient } = ctx.clients;
  let running = false;

  const applyXsltLocale = (): void => {
    x.openBtn.textContent = t('toolbar.xslt');
    x.title.textContent = t('xslt.dialog.title');
    x.intro.textContent = t('xslt.dialog.intro');
    x.limitNote.textContent = t('xslt.dialog.limitNote');
    x.unsupportedNote.textContent = t('xslt.dialog.unsupported');
    x.unsupportedNote.hidden = isXsltSupportedHere();
    x.sourceLabel.textContent = t('xslt.source.label');
    x.sourceFilesOption.textContent = t('xslt.source.files');
    x.sourceProjectOption.textContent = t('xslt.source.project');
    x.addFilesBtn.textContent = t('xslt.dialog.addFiles');
    x.addFolderBtn.textContent = t('xslt.dialog.addFolder');
    x.clearBtn.textContent = t('xslt.dialog.clear');
    x.fileList.setAttribute('aria-label', t('xslt.dialog.filesLabel'));
    x.rootLabel.textContent = t('xslt.dialog.rootLabel');
    x.projectLabel.textContent = t('xslt.project.selectLabel');
    x.scenarioLabel.textContent = t('xslt.scenario.label');
    x.scenarioRunBtn.textContent = t('xslt.scenario.run');
    x.scenarioDeleteBtn.textContent = t('xslt.scenario.delete');
    x.scenarioNameLabel.textContent = t('xslt.scenario.nameLabel');
    x.scenarioSaveBtn.textContent = t('xslt.scenario.save');
    x.paramsLabel.textContent = t('xslt.params.label');
    x.diagnosticsList.setAttribute('aria-label', t('xslt.dialog.diagnosticsLabel'));
    x.closeBtn.textContent = t('xslt.dialog.close');
    x.runBtn.textContent = t('xslt.dialog.run');
    const files = [...state.xsltFiles.keys()];
    x.fileCount.textContent =
      files.length === 0
        ? t('xslt.dialog.noFiles')
        : t('xslt.dialog.fileCount', {
            count: files.length,
            stylesheets: files.filter(isStylesheetPath).length,
          });
  };

  const setStatus = (text: string): void => {
    x.statusLine.hidden = text === '';
    x.statusLine.textContent = text;
  };

  const renderDiagnostics = (diagnostics: readonly import('@xmlens/core').Diagnostic[]): void => {
    x.diagnosticsList.replaceChildren();
    for (const diag of diagnostics) {
      const li = document.createElement('li');
      li.className = `xslt-diagnostic xslt-diagnostic-${diag.severity}`;
      const text = formatMessage(CATALOGS[state.locale], CATALOGS.en, diag.messageKey, diag.params);
      li.textContent = `${ctx.severityLabel(diag.severity)}: ${text}`;
      x.diagnosticsList.appendChild(li);
    }
    x.diagnosticsList.hidden = diagnostics.length === 0;
  };

  /** Opens `output` in a new tab named after the source document and the output method. */
  const openResultTab = (output: string, fileName: string): void => {
    actions.createAndActivateBlankTab();
    const tabId = state.tabsManager.activeTabId;
    const fresh = state.editor?.createEmptyState(output) ?? null;
    state.tabsManager = updateTab(state.tabsManager, tabId, (tab) => ({
      ...tab,
      filename: fileName,
      editorState: fresh,
      // Unsaved generated content: closing the tab must ask first.
      documentEditState: transitionDocumentEditState(tab.documentEditState, {
        type: 'user-edited',
      }),
    }));
    if (fresh !== null) {
      state.editor?.setState(fresh);
    }
    actions.renderTabBar();
    actions.updateStatusViews();
    void actions.runWorkerCheckForTab(tabId, output, { assumedEncoding: 'UTF-8' });
  };

  /** Transforms the active tab; returns whether a result tab was opened. */
  const runXsltTransform = async (run?: {
    readonly stylesheetPath: string;
    readonly params: Readonly<Record<string, string>>;
  }): Promise<boolean> => {
    if (running) {
      return false;
    }
    actions.saveActiveEditorSnapshot();
    const tab = actions.getCurrentTab();
    const text = state.editor?.getText() ?? '';
    renderDiagnostics([]);
    if (text.trim() === '') {
      setStatus(t('xslt.dialog.empty'));
      return false;
    }
    const parsedParams =
      run !== undefined
        ? { params: run.params, invalidLines: [] }
        : parseXsltParams(x.paramsInput.value);
    if (parsedParams.invalidLines.length > 0) {
      setStatus(t('xslt.params.invalid', { lines: parsedParams.invalidLines.join(', ') }));
      return false;
    }

    running = true;
    x.runBtn.disabled = true;
    try {
      let build: () => Promise<BuildXsdBundleResult>;
      let sourceUri = 'project:/untitled-source.xml';
      if (run !== undefined || state.xsltSource === 'project') {
        const project = await actions.loadProjectContext();
        if (!project) {
          setStatus(t('xslt.dialog.noProject'));
          return false;
        }
        const path = run?.stylesheetPath ?? state.xsltProjectPath;
        if (path === null || !project.paths.includes(path)) {
          setStatus(t('xslt.dialog.rootMissing', { path: path ?? '' }));
          return false;
        }
        const binding = state.projectBindings.get(tab.id);
        if (binding !== undefined && binding.projectId === project.projectId) {
          sourceUri = `project:/${binding.path}`;
        }
        build = () => buildProjectXsdBundle(project.fs, project.manifest, project.paths, path);
      } else {
        const rootPath = state.xsltRootPath;
        if (rootPath === null || !state.xsltFiles.has(rootPath)) {
          setStatus(t('xslt.dialog.noRoot'));
          return false;
        }
        build = () => buildXsdBundle(state.xsltFiles, rootPath);
      }
      setStatus(t('xslt.dialog.running'));
      const built = await build();
      if (!built.ok) {
        setStatus(t('xslt.result.stylesheetError'));
        renderDiagnostics(built.diagnostics);
        return false;
      }
      const call = await xsltWorkerClient.transform({
        bundle: built.bundle,
        source: new TextEncoder().encode(text),
        sourceUri,
        params: parsedParams.params,
      });
      const mapped = mapXsltCallResult(call);
      if (mapped === null) {
        return false; // Cancelled (dialog closed or a newer run started).
      }
      const diagnostics = [...built.diagnostics, ...mapped.diagnostics];
      if (mapped.outcome !== 'ok' || mapped.output === null) {
        setStatus(t(resultKey(mapped.outcome)));
        renderDiagnostics(diagnostics);
        return false;
      }
      setStatus(t('xslt.dialog.done'));
      renderDiagnostics(diagnostics);
      openResultTab(mapped.output, outputFileName(mapped.outputMethod, tab.filename));
      return true;
    } finally {
      running = false;
      x.runBtn.disabled = false;
    }
  };

  return { applyXsltLocale, runXsltTransform };
}
