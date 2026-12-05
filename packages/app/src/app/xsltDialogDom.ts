import { createEl } from './dom';

/**
 * DOM of the XSLT transformation dialog and its toolbar button (text is set by `applyXsltLocale`).
 * Every id and class is `xslt-` prefixed so selectors never collide with the XSD/DTD dialogs.
 */
export function buildXsltDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-button', type: 'button' },
  });

  const dialog = createEl('dialog', {
    className: 'about-dialog xslt-dialog',
    attrs: {
      id: 'xslt-dialog',
      'aria-labelledby': 'xslt-dialog-title',
      'aria-describedby': 'xslt-dialog-intro xslt-dialog-limit',
    },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'xslt-dialog-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'xslt-dialog-intro' } });
  const limitNote = createEl('p', { className: 'save-hint', attrs: { id: 'xslt-dialog-limit' } });
  const unsupportedNote = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'xslt-dialog-unsupported', role: 'status' },
  });
  unsupportedNote.hidden = true;

  const sourceField = createEl('div', { className: 'save-field' });
  const sourceLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xslt-source-select' },
  });
  const sourceSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xslt-source-select' },
  });
  const sourceFilesOption = createEl('option', { attrs: { value: 'files' } });
  const sourceProjectOption = createEl('option', { attrs: { value: 'project' } });
  sourceSelect.append(sourceFilesOption, sourceProjectOption);
  sourceField.append(sourceLabel, sourceSelect);
  sourceField.hidden = true;

  const filesInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: {
      id: 'xslt-files-input',
      type: 'file',
      multiple: '',
      accept: '.xsl,.xslt,.xml',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });
  const folderInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: { id: 'xslt-folder-input', type: 'file', tabindex: '-1', 'aria-hidden': 'true' },
  });
  folderInput.setAttribute('webkitdirectory', '');
  const addFilesBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-add-files', type: 'button' },
  });
  const addFolderBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-add-folder', type: 'button' },
  });
  const clearBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-clear', type: 'button' },
  });
  const pickRow = createEl('div', { className: 'xslt-row' });
  pickRow.append(addFilesBtn, addFolderBtn, clearBtn, filesInput, folderInput);

  const fileCount = createEl('p', {
    attrs: { id: 'xslt-file-count', role: 'status', 'aria-live': 'polite' },
  });
  const fileList = createEl('ul', {
    className: 'xslt-file-list',
    attrs: { id: 'xslt-file-list', tabindex: '0' },
  });
  const rootField = createEl('div', { className: 'save-field' });
  const rootLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xslt-root-select' },
  });
  const rootSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xslt-root-select' },
  });
  rootField.append(rootLabel, rootSelect);

  const localSection = createEl('div');
  localSection.append(pickRow, fileCount, fileList, rootField);

  const projectSection = createEl('div');
  projectSection.hidden = true;
  const projectInfo = createEl('p', {
    attrs: { id: 'xslt-project-info', role: 'status', 'aria-live': 'polite' },
  });
  const projectField = createEl('div', { className: 'save-field' });
  const projectLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xslt-project-select' },
  });
  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xslt-project-select' },
  });
  projectField.append(projectLabel, projectSelect);

  const scenarioField = createEl('div', { className: 'save-field' });
  const scenarioLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xslt-scenario-select' },
  });
  const scenarioSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xslt-scenario-select' },
  });
  const scenarioRunBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-scenario-run', type: 'button' },
  });
  const scenarioDeleteBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-scenario-delete', type: 'button' },
  });
  const scenarioRow = createEl('div', { className: 'xslt-row' });
  scenarioRow.append(scenarioSelect, scenarioRunBtn, scenarioDeleteBtn);
  scenarioField.append(scenarioLabel, scenarioRow);

  const scenarioNameField = createEl('div', { className: 'save-field' });
  const scenarioNameLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xslt-scenario-name' },
  });
  const scenarioNameInput = createEl('input', {
    className: 'save-input',
    attrs: { id: 'xslt-scenario-name', type: 'text' },
  });
  const scenarioSaveBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-scenario-save', type: 'button' },
  });
  const scenarioNameRow = createEl('div', { className: 'xslt-row' });
  scenarioNameRow.append(scenarioNameInput, scenarioSaveBtn);
  scenarioNameField.append(scenarioNameLabel, scenarioNameRow);
  projectSection.append(projectInfo, projectField, scenarioField, scenarioNameField);

  const paramsField = createEl('div', { className: 'save-field' });
  const paramsLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xslt-params' },
  });
  const paramsInput = createEl('textarea', {
    className: 'save-input xslt-params',
    attrs: { id: 'xslt-params', rows: '3', spellcheck: 'false', autocomplete: 'off' },
  });
  paramsField.append(paramsLabel, paramsInput);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'xslt-dialog-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;
  const diagnosticsList = createEl('ul', {
    className: 'xslt-diagnostics',
    attrs: { id: 'xslt-diagnostics', tabindex: '0' },
  });
  diagnosticsList.hidden = true;

  body.append(
    intro,
    limitNote,
    unsupportedNote,
    sourceField,
    localSection,
    projectSection,
    paramsField,
    statusLine,
    diagnosticsList,
  );

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-close', type: 'button' },
  });
  const runBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xslt-run', type: 'button' },
  });
  footer.append(closeBtn, runBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    limitNote,
    unsupportedNote,
    sourceField,
    sourceLabel,
    sourceSelect,
    sourceFilesOption,
    sourceProjectOption,
    localSection,
    filesInput,
    folderInput,
    addFilesBtn,
    addFolderBtn,
    clearBtn,
    fileCount,
    fileList,
    rootLabel,
    rootSelect,
    projectSection,
    projectInfo,
    projectLabel,
    projectSelect,
    scenarioLabel,
    scenarioSelect,
    scenarioRunBtn,
    scenarioDeleteBtn,
    scenarioNameLabel,
    scenarioNameInput,
    scenarioSaveBtn,
    paramsLabel,
    paramsInput,
    statusLine,
    diagnosticsList,
    closeBtn,
    runBtn,
  };
}

export type XsltDom = ReturnType<typeof buildXsltDom>;
