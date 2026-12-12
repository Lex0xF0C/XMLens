import { createEl } from './dom';

export const SCHEMA_REF_TABS = [
  'overview',
  'card',
  'where',
  'layers',
  'play',
  'types',
  'usage',
  'sandbox',
  'relations',
  'reach',
  'extension',
  'profile',
  'values',
  'matrix',
  'lineage',
  'compare',
  'versions',
  'vocab',
  'sample',
  'notes',
] as const;
export type SchemaRefTab = (typeof SCHEMA_REF_TABS)[number];

/** DOM of the schema reference dialog (text is set by `applySchemaRefLocale`). */
export function buildSchemaRefDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-ref-open', type: 'button' },
  });
  const dialog = createEl('dialog', {
    className: 'about-dialog schema-ref-dialog',
    attrs: { 'aria-labelledby': 'schema-ref-title', 'aria-describedby': 'schema-ref-intro' },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'schema-ref-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'schema-ref-intro' } });
  const navRow = createEl('div', { className: 'ref-nav' });
  const backBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-ref-back', type: 'button' },
  });
  const forwardBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-ref-forward', type: 'button' },
  });
  const exportMdBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-ref-export-md', type: 'button' },
  });
  const exportHtmlBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-ref-export-html', type: 'button' },
  });
  navRow.append(backBtn, forwardBtn, exportMdBtn, exportHtmlBtn);
  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'schema-ref-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;

  const tabList = createEl('div', { className: 'ref-tabs', attrs: { role: 'tablist' } });
  const tabButtons = new Map<SchemaRefTab, HTMLButtonElement>();
  const panels = new Map<SchemaRefTab, HTMLElement>();
  const panelHost = createEl('div', { className: 'ref-panels' });
  for (const id of SCHEMA_REF_TABS) {
    const tab = createEl('button', {
      className: 'ref-tab',
      attrs: {
        type: 'button',
        role: 'tab',
        id: `schema-ref-tab-${id}`,
        'aria-controls': `schema-ref-panel-${id}`,
        'aria-selected': 'false',
        tabindex: '-1',
      },
    });
    const panel = createEl('div', {
      className: 'ref-panel',
      attrs: {
        role: 'tabpanel',
        id: `schema-ref-panel-${id}`,
        'aria-labelledby': `schema-ref-tab-${id}`,
      },
    });
    panel.hidden = true;
    tabButtons.set(id, tab);
    panels.set(id, panel);
    tabList.appendChild(tab);
    panelHost.appendChild(panel);
  }
  body.append(intro, navRow, statusLine, tabList, panelHost);

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'schema-ref-close', type: 'button' },
  });
  footer.appendChild(closeBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    backBtn,
    forwardBtn,
    exportMdBtn,
    exportHtmlBtn,
    statusLine,
    tabList,
    tabButtons,
    panels,
    closeBtn,
  };
}

export type SchemaRefDom = ReturnType<typeof buildSchemaRefDom>;
