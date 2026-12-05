/** "Copy / Save repair report" buttons in the Diagnostics panel. */
import { combineValidationExtras } from '../dtd/dtdSummary';
import { buildRepairReport, selectRepairDiagnostics } from '../repair/repairReport';
import { sanitizeDownloadFilename, triggerBlobDownload } from '../saveXml';
import { getTabBaseName } from '../tabsModel';
import { buildValidationViewModel } from '../validationView';
import type { AppContext } from './context';
import { formatMessage, type Diagnostic } from '@xmlens/core';
import { CATALOGS } from './catalogs';

export function bindRepairReport(ctx: AppContext): void {
  const { state, t, severityLabel, actions } = ctx;
  const { copyRepairBtn, saveRepairBtn, repairStatus } = ctx.dom;

  const buildReport = (): { readonly text: string; readonly name: string } | null => {
    const tab = actions.getCurrentTab();
    const viewModel = buildValidationViewModel(tab.validationStatus);
    const extras = combineValidationExtras(
      viewModel.diagnostics,
      state.xsdResults.get(tab.id),
      state.dtdResults.get(tab.id),
      state.schematronResults.get(tab.id),
    );
    if (selectRepairDiagnostics(extras.diagnostics).length === 0) {
      return null;
    }
    const name = getTabBaseName(tab);
    const text = buildRepairReport({
      diagnostics: extras.diagnostics,
      documentName: name,
      formatMessage: (diag: Diagnostic) =>
        formatMessage(CATALOGS[state.locale], CATALOGS.en, diag.messageKey, diag.params),
      labels: {
        title: t('repair.title'),
        document: t('repair.document'),
        summary: (errors, warnings) => t('repair.summary', { errors, warnings }),
        sourceHeading: (source, count) =>
          t('repair.sourceHeading', { source: t(`repair.source.${source}`), count }),
        location: (line, column) => t('repair.location', { line, column }),
        xpath: t('repair.xpath'),
        detail: t('repair.detail'),
        severity: severityLabel,
        instruction: t('repair.instruction'),
        nothingToRepair: t('repair.nothing'),
      },
    });
    return { text, name };
  };

  copyRepairBtn.addEventListener('click', () => {
    const report = buildReport();
    if (report === null) {
      return;
    }
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard === undefined) {
      repairStatus.textContent = t('repair.copyFailed');
      return;
    }
    clipboard.writeText(report.text).then(
      () => {
        repairStatus.textContent = t('repair.copied');
      },
      () => {
        repairStatus.textContent = t('repair.copyFailed');
      },
    );
  });

  saveRepairBtn.addEventListener('click', () => {
    const report = buildReport();
    if (report === null) {
      return;
    }
    const base = sanitizeDownloadFilename(report.name.replace(/\.[^.]*$/, '') || 'document');
    triggerBlobDownload(
      new TextEncoder().encode(report.text),
      `${base}-repair-report.txt`,
      'text/plain',
    );
    repairStatus.textContent = t('repair.saved');
  });
}
