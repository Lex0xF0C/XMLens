import { createEl } from './dom';

/** DOM of the schema explorer dialog (text is set by `applyExplorerLocale`). */
export function buildExplorerDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'explorer-open-button', type: 'button' },
  });
  const dialog = createEl('dialog', {
    className: 'about-dialog schema-explorer-dialog',
    attrs: {
      'aria-labelledby': 'schema-explorer-title',
      'aria-describedby': 'schema-explorer-intro',
    },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', {
    className: 'about-title',
    attrs: { id: 'schema-explorer-title' },
  });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'schema-explorer-intro' } });

  const controls = createEl('div', { className: 'schema-explorer-controls' });
  const rootField = createEl('div', { className: 'save-field' });
  const rootLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schema-explorer-root' },
  });
  const rootSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'schema-explorer-root' },
  });
  rootField.append(rootLabel, rootSelect);

  const searchField = createEl('div', { className: 'save-field' });
  const searchLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'schema-explorer-search' },
  });
  const searchInput = createEl('input', {
    attrs: { id: 'schema-explorer-search', type: 'text', autocomplete: 'off' },
  });
  searchField.append(searchLabel, searchInput);

  const missingWrap = createEl('div', { className: 'diff-check' });
  const missingInput = createEl('input', {
    attrs: { id: 'schema-explorer-missing', type: 'checkbox' },
  });
  const missingLabel = createEl('label', { attrs: { for: 'schema-explorer-missing' } });
  missingWrap.append(missingInput, missingLabel);

  const expandBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-explorer-expand', type: 'button' },
  });
  const collapseBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-explorer-collapse', type: 'button' },
  });
  const unfocusBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-explorer-unfocus', type: 'button' },
  });
  unfocusBtn.hidden = true;
  controls.append(rootField, searchField, missingWrap, expandBtn, collapseBtn, unfocusBtn);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'schema-explorer-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;
  const summaryLine = createEl('p', {
    attrs: { id: 'schema-explorer-summary', role: 'status', 'aria-live': 'polite' },
  });
  const hint = createEl('p', { className: 'schema-explorer-hint' });

  const split = createEl('div', { className: 'schema-explorer-split' });
  const gridWrap = createEl('div', { className: 'schema-explorer-gridwrap' });
  const grid = createEl('table', {
    className: 'schema-explorer-grid',
    attrs: { id: 'schema-explorer-grid', role: 'treegrid' },
  });
  const thead = createEl('thead');
  const headRow = createEl('tr', { attrs: { role: 'row' } });
  const headers = ['name', 'type', 'cardinality', 'constraints', 'description'].map((id) =>
    createEl('th', { attrs: { scope: 'col', role: 'columnheader', 'data-col': id } }),
  );
  headRow.append(...headers);
  thead.appendChild(headRow);
  const tbody = createEl('tbody', { attrs: { id: 'schema-explorer-rows' } });
  grid.append(thead, tbody);
  gridWrap.appendChild(grid);

  const detail = createEl('section', {
    className: 'schema-explorer-detail',
    attrs: { id: 'schema-explorer-detail' },
  });
  const detailHeading = createEl('h3', { className: 'schema-explorer-detail-heading' });
  const detailBody = createEl('div', {
    attrs: { id: 'schema-explorer-detail-body', 'aria-live': 'polite' },
  });
  detail.append(detailHeading, detailBody);
  split.append(gridWrap, detail);

  body.append(intro, controls, statusLine, summaryLine, hint, split);

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-explorer-close', type: 'button' },
  });
  footer.appendChild(closeBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    rootLabel,
    rootSelect,
    searchLabel,
    searchInput,
    missingInput,
    missingLabel,
    expandBtn,
    collapseBtn,
    unfocusBtn,
    statusLine,
    summaryLine,
    hint,
    grid,
    headers,
    tbody,
    detailHeading,
    detailBody,
    closeBtn,
  };
}

export type ExplorerDom = ReturnType<typeof buildExplorerDom>;
