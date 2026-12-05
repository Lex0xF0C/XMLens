import { createEl } from './dom';

/** DOM of the XML comparison dialog and its toolbar button (text is set by `applyDiffLocale`). */
export function buildDiffDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diff-button', type: 'button' },
  });

  const dialog = createEl('dialog', {
    className: 'about-dialog diff-dialog',
    attrs: { id: 'diff-dialog', 'aria-labelledby': 'diff-dialog-title' },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'diff-dialog-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'diff-dialog-intro' } });

  const otherField = createEl('div', { className: 'save-field' });
  const otherLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'diff-other-select' },
  });
  const otherSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'diff-other-select' },
  });
  otherField.append(otherLabel, otherSelect);

  const whitespaceLabel = createEl('label', { className: 'diff-check' });
  const whitespaceInput = createEl('input', {
    attrs: { id: 'diff-ignore-whitespace', type: 'checkbox' },
  });
  whitespaceInput.checked = true;
  const whitespaceText = createEl('span');
  whitespaceLabel.append(whitespaceInput, whitespaceText);

  const commentsLabel = createEl('label', { className: 'diff-check' });
  const commentsInput = createEl('input', {
    attrs: { id: 'diff-ignore-comments', type: 'checkbox' },
  });
  commentsInput.checked = true;
  const commentsText = createEl('span');
  commentsLabel.append(commentsInput, commentsText);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'diff-dialog-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;
  const resultList = createEl('ul', {
    className: 'diff-results',
    attrs: { id: 'diff-results' },
  });
  resultList.hidden = true;

  body.append(intro, otherField, whitespaceLabel, commentsLabel, statusLine, resultList);

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diff-close', type: 'button' },
  });
  const runBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diff-run', type: 'button' },
  });
  footer.append(closeBtn, runBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    otherLabel,
    otherSelect,
    whitespaceInput,
    whitespaceText,
    commentsInput,
    commentsText,
    statusLine,
    resultList,
    closeBtn,
    runBtn,
  };
}

export type DiffDom = ReturnType<typeof buildDiffDom>;
