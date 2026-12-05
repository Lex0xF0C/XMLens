import { createEl } from './dom';

/** DOM of the Schematron validation dialog and its toolbar button (text is set by `applySchematronLocale`). */
export function buildSchematronDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-button', type: 'button' },
  });

  const dialog = createEl('dialog', {
    className: 'about-dialog schematron-dialog',
    attrs: {
      'aria-labelledby': 'schematron-dialog-title',
      'aria-describedby': 'schematron-dialog-intro schematron-dialog-limit',
    },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', {
    className: 'about-title',
    attrs: { id: 'schematron-dialog-title' },
  });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'schematron-dialog-intro' } });
  const limitNote = createEl('p', {
    className: 'save-hint',
    attrs: { id: 'schematron-dialog-limit' },
  });

  const sourceField = createEl('div', { className: 'save-field' });
  const sourceLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schematron-source-select' },
  });
  const sourceSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'schematron-source-select' },
  });
  const sourceFilesOption = createEl('option', { attrs: { value: 'files' } });
  const sourceProjectOption = createEl('option', { attrs: { value: 'project' } });
  sourceSelect.append(sourceFilesOption, sourceProjectOption);
  sourceField.append(sourceLabel, sourceSelect);
  sourceField.hidden = true;

  const fileInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: {
      id: 'schematron-file-input',
      type: 'file',
      accept: '.sch,.schematron',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });
  const chooseFileBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-choose-file', type: 'button' },
  });
  const clearBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-clear', type: 'button' },
  });
  const pickRow = createEl('div', { className: 'xsd-row' });
  pickRow.append(chooseFileBtn, clearBtn, fileInput);

  const fileSummary = createEl('p', {
    attrs: { id: 'schematron-file-summary', role: 'status', 'aria-live': 'polite' },
  });

  const localSection = createEl('div');
  localSection.append(pickRow, fileSummary);

  const projectSection = createEl('div');
  projectSection.hidden = true;
  const projectInfo = createEl('p', {
    attrs: { id: 'schematron-project-info', role: 'status', 'aria-live': 'polite' },
  });
  const projectSelectField = createEl('div', { className: 'save-field' });
  const projectSelectLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schematron-project-select' },
  });
  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'schematron-project-select' },
  });
  projectSelectField.append(projectSelectLabel, projectSelect);
  const scenarioField = createEl('div', { className: 'save-field' });
  const scenarioLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schematron-scenario-select' },
  });
  const scenarioSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'schematron-scenario-select' },
  });
  const scenarioRunBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-scenario-run', type: 'button' },
  });
  const scenarioDeleteBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-scenario-delete', type: 'button' },
  });
  const scenarioRow = createEl('div', { className: 'xsd-row' });
  scenarioRow.append(scenarioSelect, scenarioRunBtn, scenarioDeleteBtn);
  scenarioField.append(scenarioLabel, scenarioRow);

  const scenarioNameField = createEl('div', { className: 'save-field' });
  const scenarioNameLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schematron-scenario-name' },
  });
  const scenarioNameInput = createEl('input', {
    className: 'save-input',
    attrs: { id: 'schematron-scenario-name', type: 'text' },
  });
  const scenarioSaveBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-scenario-save', type: 'button' },
  });
  const scenarioNameRow = createEl('div', { className: 'xsd-row' });
  scenarioNameRow.append(scenarioNameInput, scenarioSaveBtn);
  scenarioNameField.append(scenarioNameLabel, scenarioNameRow);

  projectSection.append(projectInfo, projectSelectField, scenarioField, scenarioNameField);

  const phaseField = createEl('div', { className: 'save-field' });
  const phaseLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schematron-phase-select' },
  });
  const phaseSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'schematron-phase-select' },
  });
  phaseField.append(phaseLabel, phaseSelect);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'schematron-dialog-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;

  body.append(intro, limitNote, sourceField, localSection, projectSection, phaseField, statusLine);

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-close', type: 'button' },
  });
  const validateBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-validate', type: 'button' },
  });
  const exportSvrlBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schematron-export-svrl', type: 'button' },
  });
  footer.append(exportSvrlBtn, closeBtn, validateBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    limitNote,
    sourceField,
    sourceLabel,
    sourceSelect,
    sourceFilesOption,
    sourceProjectOption,
    localSection,
    fileInput,
    chooseFileBtn,
    clearBtn,
    fileSummary,
    projectSection,
    projectInfo,
    projectSelectLabel,
    projectSelect,
    scenarioSelect,
    scenarioLabel,
    scenarioRunBtn,
    scenarioDeleteBtn,
    scenarioNameLabel,
    scenarioNameInput,
    scenarioSaveBtn,
    phaseField,
    phaseLabel,
    phaseSelect,
    statusLine,
    exportSvrlBtn,
    closeBtn,
    validateBtn,
  };
}

export type SchematronDom = ReturnType<typeof buildSchematronDom>;
