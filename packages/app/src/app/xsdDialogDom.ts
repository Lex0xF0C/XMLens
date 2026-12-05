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
  body.append(intro, pickRow, fileCount, fileList, catalogNote, rootField, statusLine);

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
  };
}

export type XsdDom = ReturnType<typeof buildXsdDom>;
