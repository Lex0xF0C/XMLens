import { createEl } from './dom';

/** DOM of the XSD validation dialog and its toolbar button (text is set by `applyXsdLocale`). */
export function buildXsdDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-button', type: 'button' },
  });

  const dialog = createEl('dialog', {
    className: 'about-dialog xsd-dialog',
    attrs: { 'aria-labelledby': 'xsd-dialog-title' },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'xsd-dialog-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p');
  const filesInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: {
      id: 'xsd-files-input',
      type: 'file',
      multiple: '',
      accept: '.xsd,.xml',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });
  const folderInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: { id: 'xsd-folder-input', type: 'file', tabindex: '-1', 'aria-hidden': 'true' },
  });
  folderInput.setAttribute('webkitdirectory', '');
  const addFilesBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-add-files', type: 'button' },
  });
  const addFolderBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-add-folder', type: 'button' },
  });
  const clearBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-clear', type: 'button' },
  });
  const pickRow = createEl('div', { className: 'xsd-row' });
  pickRow.append(addFilesBtn, addFolderBtn, clearBtn, filesInput, folderInput);

  const fileCount = createEl('p', { attrs: { id: 'xsd-file-count', role: 'status' } });
  const fileList = createEl('ul', {
    className: 'xsd-file-list',
    attrs: { id: 'xsd-file-list', tabindex: '0' },
  });
  const catalogNote = createEl('p', { className: 'save-hint' });

  const rootField = createEl('div', { className: 'save-field' });
  const rootLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xsd-root-select' },
  });
  const rootSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xsd-root-select' },
  });
  rootField.append(rootLabel, rootSelect);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'xsd-dialog-status', role: 'status' },
  });
  statusLine.hidden = true;

  // Schema source switch and the Project section (shown only while a Project exists).
  const sourceField = createEl('div', { className: 'save-field' });
  const sourceLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xsd-source-select' },
  });
  const sourceSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xsd-source-select' },
  });
  const sourceFilesOption = createEl('option', { attrs: { value: 'files' } });
  const sourceProjectOption = createEl('option', { attrs: { value: 'project' } });
  sourceSelect.append(sourceFilesOption, sourceProjectOption);
  sourceField.append(sourceLabel, sourceSelect);
  sourceField.hidden = true;

  const localSection = createEl('div');
  localSection.append(pickRow, fileCount, fileList, catalogNote, rootField);

  const projectSection = createEl('div');
  projectSection.hidden = true;
  const projectInfo = createEl('p', { attrs: { id: 'xsd-project-info', role: 'status' } });
  const projectRootField = createEl('div', { className: 'save-field' });
  const projectRootLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xsd-project-root-select' },
  });
  const projectRootSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xsd-project-root-select' },
  });
  const projectRootHint = createEl('p', { className: 'save-hint' });
  projectRootField.append(projectRootLabel, projectRootSelect, projectRootHint);

  const scenarioField = createEl('div', { className: 'save-field' });
  const scenarioLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xsd-scenario-select' },
  });
  const scenarioSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xsd-scenario-select' },
  });
  const scenarioRow = createEl('div', { className: 'xsd-row' });
  const scenarioRunBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-scenario-run', type: 'button' },
  });
  const scenarioDeleteBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-scenario-delete', type: 'button' },
  });
  scenarioRow.append(scenarioSelect, scenarioRunBtn, scenarioDeleteBtn);
  scenarioField.append(scenarioLabel, scenarioRow);

  const scenarioNameField = createEl('div', { className: 'save-field' });
  const scenarioNameLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'xsd-scenario-name' },
  });
  const scenarioNameInput = createEl('input', {
    className: 'save-input',
    attrs: { id: 'xsd-scenario-name', type: 'text' },
  });
  const scenarioSaveBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-scenario-save', type: 'button' },
  });
  const scenarioNameRow = createEl('div', { className: 'xsd-row' });
  scenarioNameRow.append(scenarioNameInput, scenarioSaveBtn);
  scenarioNameField.append(scenarioNameLabel, scenarioNameRow);
  projectSection.append(projectInfo, projectRootField, scenarioField, scenarioNameField);

  const completeNote = createEl('p', { attrs: { id: 'xsd-complete-note' } });
  const completeUseBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-complete-use', type: 'button' },
  });
  const completeOffBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-complete-off', type: 'button' },
  });
  const completeRow = createEl('div', { className: 'xsd-row' });
  completeRow.append(completeUseBtn, completeOffBtn);

  body.append(
    intro,
    sourceField,
    localSection,
    projectSection,
    completeNote,
    completeRow,
    statusLine,
  );

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-close', type: 'button' },
  });
  const validateBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xsd-validate', type: 'button' },
  });
  footer.append(closeBtn, validateBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    filesInput,
    folderInput,
    addFilesBtn,
    addFolderBtn,
    clearBtn,
    fileCount,
    fileList,
    catalogNote,
    rootLabel,
    rootSelect,
    statusLine,
    closeBtn,
    validateBtn,
    completeNote,
    completeUseBtn,
    completeOffBtn,
    sourceField,
    sourceLabel,
    sourceSelect,
    sourceFilesOption,
    sourceProjectOption,
    localSection,
    projectSection,
    projectInfo,
    projectRootLabel,
    projectRootSelect,
    projectRootHint,
    scenarioLabel,
    scenarioSelect,
    scenarioRunBtn,
    scenarioDeleteBtn,
    scenarioNameLabel,
    scenarioNameInput,
    scenarioSaveBtn,
  };
}

export type XsdDom = ReturnType<typeof buildXsdDom>;
