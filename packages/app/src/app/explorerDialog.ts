/**
 * Schema explorer: a read-only, text-first view of the active XSD. An expandable tree table lists
 * every element and attribute with its type, cardinality, constraints, and `xs:documentation`;
 * a detail pane shows the full text, restriction facets, source line, and other places that use the
 * same type or name. Search, "no description" filter, and focus help a reader review a schema.
 * Nothing is edited and nothing leaves the browser.
 */
import {
  buildExplorerRows,
  buildXsdDiagram,
  expandableIds,
  expandedToDepth,
  filterVisibleIds,
  findNodePath,
  findUsages,
  formatCardinality,
  formatXsdPath,
  isDeclaration,
  summarizeFacets,
  type XsdDiagramNode,
  type XsdExplorerRow,
} from '@xmlens/core';
import { createEl } from './dom';
import { loadProjectSchemaTexts } from '../xsd/projectSchemaTexts';
import type { AppActions, AppContext } from './context';

const INITIAL_DEPTH = 3;
const MAX_BOXES = 20_000;

export function createExplorerDialog(
  ctx: AppContext,
): Pick<AppActions, 'applySchemaExplorerLocale'> {
  const { state, t } = ctx;
  const d = ctx.dom.explorer;

  let root: XsdDiagramNode | null = null;
  let expanded = new Set<number>();
  let selectedId: number | null = null;
  let focusId: number | null = null;
  let rows: XsdExplorerRow[] = [];
  let loadSeq = 0;

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const applySchemaExplorerLocale = (): void => {
    d.openBtn.textContent = t('toolbar.explorer');
    d.title.textContent = t('explorer.dialog.title');
    d.intro.textContent = t('explorer.dialog.intro');
    d.rootLabel.textContent = t('explorer.root.label');
    d.searchLabel.textContent = t('explorer.search.label');
    d.missingLabel.textContent = t('explorer.filter.missingDoc');
    d.expandBtn.textContent = t('explorer.expandAll');
    d.collapseBtn.textContent = t('explorer.collapseAll');
    d.unfocusBtn.textContent = t('explorer.unfocus');
    d.hint.textContent = t('explorer.hint');
    d.grid.setAttribute('aria-label', t('explorer.table.label'));
    const cols = ['name', 'type', 'cardinality', 'constraints', 'description'] as const;
    d.headers.forEach((th, i) => {
      th.textContent = t(`explorer.col.${cols[i] ?? 'name'}`);
    });
    d.detailHeading.textContent = t('explorer.detail.heading');
    d.closeBtn.textContent = t('explorer.close');
    if (root !== null) {
      render();
    }
  };

  const nodeById = (id: number | null): XsdDiagramNode | undefined => {
    if (root === null || id === null) {
      return undefined;
    }
    const chain = findNodePath(root, id);
    return chain?.[chain.length - 1];
  };

  const kindLabel = (n: XsdDiagramNode): string => t(`explorer.kind.${n.kind}`);

  const nameText = (n: XsdDiagramNode): string => {
    switch (n.kind) {
      case 'attribute':
        return `@${n.label}`;
      case 'sequence':
      case 'choice':
      case 'all':
        return `(${n.label})`;
      case 'recursive':
        return `${n.label} (${t('explorer.kind.recursive')})`;
      case 'external':
        return `${n.label} (${t('explorer.kind.external')})`;
      case 'repeat':
        return `${n.label} (${t('explorer.kind.repeat')})`;
      default:
        return n.label;
    }
  };

  const cardinalityText = (n: XsdDiagramNode): string => {
    if (n.kind === 'attribute') {
      return n.required === true ? t('explorer.required') : t('explorer.optional');
    }
    if (n.kind === 'any' && n.label === '@*') {
      return '';
    }
    return formatCardinality(n);
  };

  const constraintText = (n: XsdDiagramNode): string => {
    const parts: string[] = [];
    if (n.facets !== undefined && n.facets.length > 0) {
      parts.push(summarizeFacets(n.facets));
    }
    if (n.defaultValue !== undefined) {
      parts.push(`default: ${n.defaultValue}`);
    }
    if (n.fixedValue !== undefined) {
      parts.push(`fixed: ${n.fixedValue}`);
    }
    if (n.nillable === true) {
      parts.push('nillable');
    }
    return parts.join('; ');
  };

  const typeText = (n: XsdDiagramNode): string => {
    if (n.typeLabel === undefined) {
      return '';
    }
    return n.baseType !== undefined && n.baseType !== n.typeLabel
      ? `${n.typeLabel} (${n.baseType})`
      : n.typeLabel;
  };

  const descriptionText = (n: XsdDiagramNode): string =>
    (n.fullDocumentation ?? '').replace(/\s*\n+\s*/g, ' ');

  const jump = (n: XsdDiagramNode): void => {
    if (n.offset === undefined) {
      return;
    }
    d.dialog.close();
    state.editor?.setSelection(n.offset, { focus: true, scrollIntoView: true });
  };

  const currentFilter = () => ({
    text: d.searchInput.value,
    missingDocumentation: d.missingInput.checked,
  });

  const rowElements = (): HTMLTableRowElement[] => [
    ...d.tbody.querySelectorAll<HTMLTableRowElement>('tr'),
  ];

  const focusRow = (id: number | null): void => {
    const el = rowElements().find((r) => r.dataset['nodeId'] === String(id));
    el?.focus();
  };

  const select = (id: number, options?: { focus?: boolean }): void => {
    selectedId = id;
    for (const r of rowElements()) {
      const on = r.dataset['nodeId'] === String(id);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
      r.tabIndex = on ? 0 : -1;
    }
    renderDetail();
    if (options?.focus === true) {
      focusRow(id);
    }
  };

  const toggle = (id: number, open: boolean): void => {
    if (open) {
      expanded.add(id);
    } else {
      expanded.delete(id);
    }
    render();
    focusRow(id);
  };

  const onRowKey = (event: KeyboardEvent, row: XsdExplorerRow, index: number): void => {
    const filtering = filterVisibleIds(root as XsdDiagramNode, currentFilter()) !== null;
    switch (event.key) {
      case 'ArrowDown': {
        const next = rows[index + 1];
        if (next !== undefined) select(next.node.id, { focus: true });
        break;
      }
      case 'ArrowUp': {
        const prev = rows[index - 1];
        if (prev !== undefined) select(prev.node.id, { focus: true });
        break;
      }
      case 'Home':
        if (rows[0] !== undefined) select(rows[0].node.id, { focus: true });
        break;
      case 'End': {
        const last = rows[rows.length - 1];
        if (last !== undefined) select(last.node.id, { focus: true });
        break;
      }
      case 'ArrowRight':
        if (row.expandable && !row.expanded && !filtering) {
          toggle(row.node.id, true);
        } else if (row.expanded) {
          const next = rows[index + 1];
          if (next !== undefined) select(next.node.id, { focus: true });
        }
        break;
      case 'ArrowLeft':
        if (row.expanded && !filtering) {
          toggle(row.node.id, false);
        } else {
          for (let i = index - 1; i >= 0; i -= 1) {
            const candidate = rows[i];
            if (candidate !== undefined && candidate.depth < row.depth) {
              select(candidate.node.id, { focus: true });
              break;
            }
          }
        }
        break;
      case 'Enter':
        jump(row.node);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const render = (): void => {
    if (root === null) {
      d.tbody.replaceChildren();
      return;
    }
    const filter = filterVisibleIds(root, currentFilter());
    rows = buildExplorerRows(root, {
      expanded,
      expandAll: filter !== null,
      visible: filter?.visible ?? null,
      focusId,
    });
    if (selectedId === null || !rows.some((r) => r.node.id === selectedId)) {
      selectedId = rows[0]?.node.id ?? null;
    }
    d.unfocusBtn.hidden = focusId === null;
    d.summaryLine.textContent =
      filter === null
        ? t('explorer.summary', { rows: rows.length })
        : t('explorer.summary.filtered', { rows: rows.length, matches: filter.matches });
    const fragment = document.createDocumentFragment();
    rows.forEach((row, index) => {
      const n = row.node;
      const tr = createEl('tr', {
        className: 'schema-explorer-row',
        attrs: {
          role: 'row',
          'aria-level': String(row.depth + 1),
          'aria-selected': n.id === selectedId ? 'true' : 'false',
          tabindex: n.id === selectedId ? '0' : '-1',
          'data-node-id': String(n.id),
          'data-kind': n.kind,
        },
      });
      if (row.expandable) {
        tr.setAttribute('aria-expanded', row.expanded ? 'true' : 'false');
      }
      const nameCell = createEl('td', {
        className: 'schema-explorer-name',
        attrs: { role: 'gridcell' },
      });
      // Indentation by spacer elements: the strict CSP/e2e checks forbid inline `style` writes.
      for (let i = 0; i < row.depth; i += 1) {
        nameCell.appendChild(
          createEl('span', {
            className: 'schema-explorer-indent',
            attrs: { 'aria-hidden': 'true' },
          }),
        );
      }
      const mark = createEl('span', {
        className: 'schema-explorer-twisty',
        text: row.expandable ? (row.expanded ? '-' : '+') : '',
        attrs: { 'aria-hidden': 'true' },
      });
      if (row.expandable) {
        mark.addEventListener('click', (e) => {
          e.stopPropagation();
          if (filter === null) {
            toggle(n.id, !row.expanded);
          }
        });
      }
      nameCell.append(mark, document.createTextNode(nameText(n)));
      const cell = (text: string, className: string) =>
        createEl('td', { className, text, attrs: { role: 'gridcell' } });
      tr.append(
        nameCell,
        cell(typeText(n), 'schema-explorer-type'),
        cell(cardinalityText(n), 'schema-explorer-card'),
        cell(constraintText(n), 'schema-explorer-constraints'),
        cell(descriptionText(n), 'schema-explorer-desc'),
      );
      tr.addEventListener('click', () => select(n.id, { focus: true }));
      tr.addEventListener('dblclick', () => jump(n));
      tr.addEventListener('keydown', (e) => onRowKey(e, row, index));
      fragment.appendChild(tr);
    });
    d.tbody.replaceChildren(fragment);
    renderDetail();
  };

  const dlRow = (dl: HTMLElement, label: string, value: string | HTMLElement): void => {
    dl.appendChild(createEl('dt', { text: label }));
    const dd = createEl('dd');
    if (typeof value === 'string') {
      dd.textContent = value;
    } else {
      dd.appendChild(value);
    }
    dl.appendChild(dd);
  };

  /** Selects a node anywhere in the tree: clears focus/filter when they hide it and expands ancestors. */
  const reveal = (id: number): void => {
    if (root === null) {
      return;
    }
    const chain = findNodePath(root, id) ?? [];
    if (focusId !== null && !chain.some((n) => n.id === focusId)) {
      focusId = null;
    }
    const filter = filterVisibleIds(root, currentFilter());
    if (filter !== null && !filter.visible.has(id)) {
      d.searchInput.value = '';
      d.missingInput.checked = false;
    }
    for (const n of chain.slice(0, -1)) {
      expanded.add(n.id);
    }
    selectedId = id;
    render();
    focusRow(id);
  };

  function renderDetail(): void {
    const n = nodeById(selectedId);
    if (root === null || n === undefined) {
      d.detailBody.replaceChildren(createEl('p', { text: t('explorer.detail.none') }));
      return;
    }
    const chain = findNodePath(root, n.id) ?? [n];
    const dl = createEl('dl', { className: 'schema-explorer-dl' });
    dlRow(dl, t('explorer.detail.name'), nameText(n));
    dlRow(dl, t('explorer.detail.kind'), kindLabel(n));
    if (isDeclaration(n)) {
      dlRow(dl, t('explorer.detail.path'), formatXsdPath(chain));
    }
    if (n.typeLabel !== undefined) {
      dlRow(dl, t('explorer.detail.type'), n.typeLabel);
    }
    if (n.baseType !== undefined) {
      dlRow(dl, t('explorer.detail.baseType'), n.baseType);
    }
    const card = cardinalityText(n);
    if (card !== '') {
      dlRow(
        dl,
        t('explorer.detail.cardinality'),
        n.kind === 'attribute' ? card : `${card} (${n.minOccurs}..${n.maxOccurs})`,
      );
    }
    if (n.facets !== undefined && n.facets.length > 0) {
      const list = createEl('ul', { className: 'schema-explorer-facets' });
      for (const f of n.facets) {
        list.appendChild(createEl('li', { text: `${f.name}: ${f.value}` }));
      }
      dlRow(dl, t('explorer.detail.facets'), list);
    }
    if (n.defaultValue !== undefined) dlRow(dl, t('explorer.detail.default'), n.defaultValue);
    if (n.fixedValue !== undefined) dlRow(dl, t('explorer.detail.fixed'), n.fixedValue);
    if (n.nillable === true) dlRow(dl, t('explorer.detail.nillable'), t('explorer.yes'));
    if (isDeclaration(n)) {
      dlRow(
        dl,
        t('explorer.detail.description'),
        createEl('p', {
          className: 'schema-explorer-doc',
          text: n.fullDocumentation ?? t('explorer.noDescription'),
        }),
      );
      if (n.typeDocumentation !== undefined) {
        dlRow(
          dl,
          t('explorer.detail.typeDescription'),
          createEl('p', { className: 'schema-explorer-doc', text: n.typeDocumentation }),
        );
      }
    }
    dlRow(
      dl,
      t('explorer.detail.source'),
      n.line !== undefined
        ? t('explorer.detail.sourceLine', { line: n.line })
        : t('explorer.detail.sourceOther'),
    );

    const actions = createEl('div', { className: 'schema-explorer-actions' });
    const goBtn = createEl('button', {
      className: 'tb-btn',
      text: t('explorer.goto'),
      attrs: { type: 'button', id: 'schema-explorer-goto' },
    });
    goBtn.disabled = n.offset === undefined;
    goBtn.addEventListener('click', () => jump(n));
    actions.appendChild(goBtn);
    if (n.children.length > 0 || focusId !== null) {
      const focusBtn = createEl('button', {
        className: 'tb-btn',
        text: focusId === n.id ? t('explorer.unfocus') : t('explorer.focus'),
        attrs: { type: 'button', id: 'schema-explorer-focus' },
      });
      focusBtn.addEventListener('click', () => {
        focusId = focusId === n.id ? null : n.id;
        expanded.add(n.id);
        selectedId = n.id;
        render();
        focusRow(n.id);
      });
      actions.appendChild(focusBtn);
    }

    const parts: HTMLElement[] = [dl, actions];
    if (isDeclaration(n)) {
      const usages = findUsages(root, n);
      const heading = createEl('h4', {
        className: 'schema-explorer-usage-heading',
        text: t('explorer.usage.heading', { count: usages.length }),
      });
      parts.push(heading);
      if (usages.length === 0) {
        parts.push(createEl('p', { text: t('explorer.usage.none') }));
      } else {
        const list = createEl('ul', {
          className: 'schema-explorer-usages',
          attrs: { id: 'schema-explorer-usages' },
        });
        for (const u of usages) {
          const li = createEl('li');
          const btn = createEl('button', {
            className: 'tb-btn',
            text: u.path,
            attrs: { type: 'button' },
          });
          btn.addEventListener('click', () => reveal(u.node.id));
          li.append(
            btn,
            document.createTextNode(
              ` ${t(u.reason === 'type' ? 'explorer.usage.type' : 'explorer.usage.name')}`,
            ),
          );
          list.appendChild(li);
        }
        parts.push(list);
      }
    }
    d.detailBody.replaceChildren(...parts);
  }

  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    ctx.actions.saveActiveEditorSnapshot();
    const text = state.editor?.getText() ?? '';
    // An empty select means the dialog was just opened: start from the shared schema focus.
    const wanted = d.rootSelect.value === '' ? state.schemaFocus : d.rootSelect.value;
    const additionalSchemas = await loadProjectSchemaTexts(ctx);
    if (seq !== loadSeq) return;
    const build = (rootElement: string | undefined) =>
      buildXsdDiagram(text, {
        ...(rootElement === undefined ? {} : { rootElement }),
        additionalSchemas,
        maxBoxes: MAX_BOXES,
      });
    let result = build(wanted);
    if (!result.ok && result.reason === 'unknown-root' && d.rootSelect.value === '') {
      result = build(undefined);
    }
    if (!result.ok) {
      root = null;
      rows = [];
      d.rootSelect.replaceChildren();
      d.rootSelect.disabled = true;
      d.summaryLine.textContent = '';
      d.tbody.replaceChildren();
      d.detailBody.replaceChildren();
      say(t(`diagram.error.${result.reason}`));
      return;
    }
    if (wanted === undefined || d.rootSelect.options.length !== result.globalElements.length) {
      d.rootSelect.replaceChildren();
      for (const name of result.globalElements) {
        d.rootSelect.appendChild(createEl('option', { text: name, attrs: { value: name } }));
      }
    }
    d.rootSelect.disabled = false;
    d.rootSelect.value = result.rootElement;
    state.schemaFocus = result.rootElement;
    say(result.truncated ? t('explorer.truncated') : '');
    root = result.root;
    expanded = expandedToDepth(result.root, INITIAL_DEPTH);
    selectedId = result.root.id;
    focusId = null;
    render();
  };

  d.openBtn.addEventListener('click', () => {
    applySchemaExplorerLocale();
    say('');
    d.rootSelect.replaceChildren();
    d.searchInput.value = '';
    d.missingInput.checked = false;
    root = null;
    if (!d.dialog.open) {
      d.dialog.showModal();
    }
    d.rootSelect.focus();
    void load();
  });
  d.rootSelect.addEventListener('change', () => {
    void load();
  });
  d.searchInput.addEventListener('input', render);
  d.missingInput.addEventListener('change', render);
  d.expandBtn.addEventListener('click', () => {
    if (root !== null) {
      expanded = expandableIds(root);
      render();
    }
  });
  d.collapseBtn.addEventListener('click', () => {
    expanded = new Set();
    render();
  });
  d.unfocusBtn.addEventListener('click', () => {
    focusId = null;
    render();
    focusRow(selectedId);
  });
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    loadSeq += 1;
    d.openBtn.focus();
  });

  return { applySchemaExplorerLocale };
}
