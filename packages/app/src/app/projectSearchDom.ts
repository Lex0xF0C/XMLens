import { createEl } from './dom';

/** DOM of the Project search & replace dialog (text is set by `applyProjectSearchLocale`). */
export function buildProjectSearchDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'psearch-button', type: 'button' },
  });
  const dialog = createEl('dialog', {
    className: 'about-dialog psearch-dialog',
    attrs: {
      'aria-labelledby': 'psearch-dialog-title',
      'aria-describedby': 'psearch-dialog-intro',
    },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'psearch-dialog-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'psearch-dialog-intro' } });
  const projectInfo = createEl('p', {
    attrs: { id: 'psearch-project-info', role: 'status', 'aria-live': 'polite' },
  });

  const field = (id: string) => {
    const wrap = createEl('div', { className: 'save-field' });
    const label = createEl('label', { className: 'save-field-label', attrs: { for: id } });
    const input = createEl('input', { attrs: { id, type: 'text', autocomplete: 'off' } });
    wrap.append(label, input);
    return { wrap, label, input };
  };
  const find = field('psearch-find');
  const replace = field('psearch-replace');

  const check = (id: string) => {
    const wrap = createEl('div', { className: 'diff-check' });
    const input = createEl('input', { attrs: { id, type: 'checkbox' } });
    const label = createEl('label', { attrs: { for: id } });
    wrap.append(input, label);
    return { wrap, label, input };
  };
  const caseCheck = check('psearch-case');
  const wordCheck = check('psearch-word');

  const searchBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'psearch-run', type: 'button' },
  });
  const replaceBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'psearch-replace-run', type: 'button' },
  });
  replaceBtn.disabled = true;
  const actionRow = createEl('div', { className: 'xsd-row' });
  actionRow.append(searchBtn, replaceBtn);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'psearch-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;

  const results = createEl('ul', {
    className: 'psearch-results',
    attrs: { id: 'psearch-results' },
  });
  results.hidden = true;

  body.append(
    intro,
    projectInfo,
    find.wrap,
    replace.wrap,
    caseCheck.wrap,
    wordCheck.wrap,
    actionRow,
    statusLine,
    results,
  );

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'psearch-close', type: 'button' },
  });
  footer.append(closeBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    projectInfo,
    findLabel: find.label,
    findInput: find.input,
    replaceLabel: replace.label,
    replaceInput: replace.input,
    caseInput: caseCheck.input,
    caseLabel: caseCheck.label,
    wordInput: wordCheck.input,
    wordLabel: wordCheck.label,
    searchBtn,
    replaceBtn,
    statusLine,
    results,
    closeBtn,
  };
}

export type ProjectSearchDom = ReturnType<typeof buildProjectSearchDom>;
