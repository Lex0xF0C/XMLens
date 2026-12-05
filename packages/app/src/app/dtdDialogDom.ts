import { createEl } from './dom';

/** DOM of the DTD validation dialog and its toolbar button (text is set by `applyDtdLocale`). */
export function buildDtdDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'dtd-button', type: 'button' },
  });

  const dialog = createEl('dialog', {
    className: 'about-dialog xsd-dialog dtd-dialog',
    attrs: {
      'aria-labelledby': 'dtd-dialog-title',
      'aria-describedby': 'dtd-dialog-intro dtd-dialog-limit',
    },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'dtd-dialog-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'dtd-dialog-intro' } });
  const limitNote = createEl('p', {
    className: 'save-hint',
    attrs: { id: 'dtd-dialog-limit' },
  });

  const sourceField = createEl('div', { className: 'save-field' });
  const sourceLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'dtd-source-select' },
  });
  const sourceSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'dtd-source-select' },
  });
  const sourceFilesOption = createEl('option', { attrs: { value: 'files' } });
  const sourceProjectOption = createEl('option', { attrs: { value: 'project' } });
  sourceSelect.append(sourceFilesOption, sourceProjectOption);
  sourceField.append(sourceLabel, sourceSelect);
  sourceField.hidden = true;

  const fileInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: {
      id: 'dtd-file-input',
      type: 'file',
      accept: '.dtd',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });
  const chooseFileBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'dtd-choose-file', type: 'button' },
  });
  const clearBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'dtd-clear', type: 'button' },
  });
  const pickRow = createEl('div', { className: 'xsd-row' });
  pickRow.append(chooseFileBtn, clearBtn, fileInput);

  const fileSummary = createEl('p', {
    attrs: { id: 'dtd-file-summary', role: 'status', 'aria-live': 'polite' },
  });

  const localSection = createEl('div');
  localSection.append(pickRow, fileSummary);

  const projectSection = createEl('div');
  projectSection.hidden = true;
  const projectInfo = createEl('p', {
    attrs: { id: 'dtd-project-info', role: 'status', 'aria-live': 'polite' },
  });
  const projectSelectField = createEl('div', { className: 'save-field' });
  const projectSelectLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'dtd-project-select' },
  });
  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'dtd-project-select' },
  });
  projectSelectField.append(projectSelectLabel, projectSelect);
  projectSection.append(projectInfo, projectSelectField);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'dtd-dialog-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;

  body.append(intro, limitNote, sourceField, localSection, projectSection, statusLine);

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'dtd-close', type: 'button' },
  });
  const validateBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'dtd-validate', type: 'button' },
  });
  footer.append(closeBtn, validateBtn);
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
    statusLine,
    closeBtn,
    validateBtn,
  };
}

export type DtdDom = ReturnType<typeof buildDtdDom>;
