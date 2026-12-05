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

  const sourceField = createEl('div', { className: 'save-field' });
  const sourceLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'diff-source-select' },
  });
  const sourceSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'diff-source-select' },
  });
  const sourceTabOption = createEl('option', { attrs: { value: 'tab' } });
  const sourceProjectOption = createEl('option', { attrs: { value: 'project' } });
  const sourceFileOption = createEl('option', { attrs: { value: 'file' } });
  sourceSelect.append(sourceTabOption, sourceProjectOption, sourceFileOption);
  sourceField.append(sourceLabel, sourceSelect);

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

  const fileInput = createEl('input', {
    className: 'hidden-download-link',
    attrs: {
      id: 'diff-file-input',
      type: 'file',
      accept: '.xml,.xsd,.xsl,.xslt,.sch,.xlf,.xliff,.svg,.html,.txt',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });
  const chooseFileBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diff-choose-file', type: 'button' },
  });
  const fileSummary = createEl('span', {
    attrs: { id: 'diff-file-summary', role: 'status', 'aria-live': 'polite' },
  });
  const fileRow = createEl('div', { className: 'xslt-row' });
  fileRow.append(chooseFileBtn, fileSummary, fileInput);
  fileRow.hidden = true;

  const viewField = createEl('div', { className: 'save-field' });
  const viewLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'diff-view-select' },
  });
  const viewSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'diff-view-select' },
  });
  const viewListOption = createEl('option', { attrs: { value: 'list' } });
  const viewSideOption = createEl('option', { attrs: { value: 'side' } });
  viewSelect.append(viewListOption, viewSideOption);
  viewField.append(viewLabel, viewSelect);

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

  const sideView = createEl('div', { className: 'diff-side', attrs: { id: 'diff-side' } });
  sideView.hidden = true;
  const leftHeading = createEl('h3', { className: 'diff-side-heading' });
  const rightHeading = createEl('h3', { className: 'diff-side-heading' });
  const leftPane = createEl('ol', {
    className: 'diff-pane',
    attrs: { id: 'diff-pane-left', tabindex: '0' },
  });
  const rightPane = createEl('ol', {
    className: 'diff-pane',
    attrs: { id: 'diff-pane-right', tabindex: '0' },
  });
  const sideNote = createEl('p', { className: 'save-hint', attrs: { id: 'diff-side-note' } });
  const leftCol = createEl('div', { className: 'diff-col' });
  leftCol.append(leftHeading, leftPane);
  const rightCol = createEl('div', { className: 'diff-col' });
  rightCol.append(rightHeading, rightPane);
  const sideCols = createEl('div', { className: 'diff-cols' });
  sideCols.append(leftCol, rightCol);
  sideView.append(sideCols, sideNote);

  body.append(
    intro,
    sourceField,
    otherField,
    fileRow,
    whitespaceLabel,
    commentsLabel,
    viewField,
    statusLine,
    resultList,
    sideView,
  );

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
    sourceLabel,
    sourceSelect,
    sourceTabOption,
    sourceProjectOption,
    sourceFileOption,
    otherField,
    otherLabel,
    otherSelect,
    fileRow,
    fileInput,
    chooseFileBtn,
    fileSummary,
    viewLabel,
    viewSelect,
    viewListOption,
    viewSideOption,
    sideView,
    leftHeading,
    rightHeading,
    leftPane,
    rightPane,
    sideNote,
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
