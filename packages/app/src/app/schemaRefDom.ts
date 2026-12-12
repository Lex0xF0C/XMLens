import { createEl } from './dom';

/**
 * Tabs in three visual groups (understand, inspect, compare and try). The order of
 * `SCHEMA_REF_TABS` is the keyboard order and follows the groups.
 */
export const SCHEMA_REF_TAB_GROUPS = [
  {
    id: 'understand',
    tabs: [
      'overview',
      'card',
      'layers',
      'play',
      'where',
      'types',
      'relations',
      'lineage',
      'sample',
    ],
  },
  { id: 'inspect', tabs: ['usage', 'reach', 'extension', 'values', 'vocab', 'notes'] },
  { id: 'compare', tabs: ['sandbox', 'compare', 'versions', 'profile', 'matrix'] },
] as const;

export const SCHEMA_REF_TABS = SCHEMA_REF_TAB_GROUPS.flatMap((g) => g.tabs);
export type SchemaRefTab = (typeof SCHEMA_REF_TAB_GROUPS)[number]['tabs'][number];
export type SchemaRefTabGroup = (typeof SCHEMA_REF_TAB_GROUPS)[number]['id'];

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
  const groupLabels = new Map<SchemaRefTabGroup, HTMLElement>();
  for (const group of SCHEMA_REF_TAB_GROUPS) {
    // The group label is a visual aid only; tabs keep their own names and one keyboard order.
    const row = createEl('div', { className: 'ref-tab-group', attrs: { role: 'none' } });
    const label = createEl('span', {
      className: 'ref-tab-group-label',
      attrs: { 'aria-hidden': 'true' },
    });
    groupLabels.set(group.id, label);
    row.appendChild(label);
    tabList.appendChild(row);
    for (const id of group.tabs) {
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
      row.appendChild(tab);
      panelHost.appendChild(panel);
    }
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
    groupLabels,
    panels,
    closeBtn,
  };
}

export type SchemaRefDom = ReturnType<typeof buildSchemaRefDom>;
