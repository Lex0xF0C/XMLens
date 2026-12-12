import {
  compareUsage,
  scanInstanceStructure,
  tableToCsv,
  tableToMarkdown,
  type UsageComparison,
  type UsageRow,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 200;
const ROW_LIMIT = 500;

/**
 * Structure in real documents: instance XML files (Project or local, read in memory) are scanned
 * and set against the schema per parent/child pair. The result is also shared with the layer map,
 * which then shows how often each element name occurs.
 */
export function createUsageView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane ref-usage');
  root.id = 'ref-usage';
  const summary = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const result = el('div');
  result.id = 'ref-usage-result';
  const onlyFindings = createEl('input', {
    attrs: { type: 'checkbox', id: 'ref-usage-findings', checked: '' },
  });
  onlyFindings.checked = true;
  let comparison: UsageComparison | undefined;

  const bounds = (r: UsageRow): string =>
    r.declaredMin === undefined
      ? '—'
      : `${r.declaredMin}..${r.declaredMax === 'unbounded' ? '∞' : (r.declaredMax ?? '')}`;

  const render = (): void => {
    const usage = env.usage.current;
    if (usage === undefined || comparison === undefined) {
      summary.textContent = t('ref.use.none');
      result.replaceChildren();
      return;
    }
    summary.textContent = t('ref.use.summary', {
      files: usage.scanned,
      names: usage.elements.size,
      skipped: usage.skipped,
    });
    const c = comparison;
    const parts: Node[] = [];

    // Element names by frequency.
    const freq = [...usage.elements.entries()].sort(
      (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]),
    );
    const names = tableOf(
      [t('ref.use.col.name'), t('ref.use.col.count'), t('ref.use.col.docs')],
      t('ref.use.names'),
    );
    for (const [name, u] of freq.slice(0, ROW_LIMIT)) {
      names.body.appendChild(
        row(
          index.elementNames.has(name)
            ? linkButton(name, () => env.openLayers(name))
            : document.createTextNode(name),
          String(u.count),
          t('ref.use.docsValue', { docs: u.docs, files: usage.scanned }),
        ),
      );
    }
    const roots = [...usage.roots.entries()].map(([n, k]) => `${n} (${k})`).join(', ');
    parts.push(
      el('h4', 'ref-h', t('ref.use.names')),
      el('p', 'ref-hint', t('ref.use.roots', { list: roots || '—' })),
      names.table,
      el('h4', 'ref-h', `${t('ref.use.unused')} (${c.unusedNames.length})`),
      el('p', 'ref-names', c.unusedNames.slice(0, ROW_LIMIT).join(', ') || t('ref.review.none')),
      el('h4', 'ref-h', `${t('ref.use.undeclared')} (${c.undeclaredNames.length})`),
      el(
        'p',
        'ref-names',
        c.undeclaredNames.slice(0, ROW_LIMIT).join(', ') || t('ref.review.none'),
      ),
    );

    // Parent/child pairs against the schema.
    const shown = onlyFindings.checked ? c.rows.filter((r) => r.finding !== 'none') : c.rows;
    const heads = [
      t('ref.use.col.parent'),
      t('ref.use.col.child'),
      t('ref.use.col.declared'),
      t('ref.use.col.count'),
      t('ref.use.col.maxPerParent'),
      t('ref.use.col.presentIn'),
      t('ref.use.col.finding'),
    ];
    const pairs = tableOf(heads, t('ref.use.pairs'));
    const flat: string[][] = [];
    for (const r of shown) {
      const cells = [
        r.parent,
        r.child,
        bounds(r),
        String(r.count),
        String(r.maxPerParent),
        t('ref.use.presentValue', { present: r.presentIn, total: r.parentCount }),
        r.finding === 'none' ? '' : t(`ref.use.finding.${r.finding}`),
      ];
      flat.push(cells);
      if (pairs.body.childElementCount < ROW_LIMIT) {
        const tr = row(...cells);
        tr.dataset['finding'] = r.finding;
        pairs.body.appendChild(tr);
      }
    }
    const exportBox = el('p', 'ref-filter');
    exportBox.append(
      textButton(t('ref.ext.exportCsv'), () =>
        env.download(tableToCsv(heads, flat, { bom: true }), 'usage.csv', 'text/csv'),
      ),
      textButton(t('ref.ext.exportMd'), () =>
        env.download(tableToMarkdown(heads, flat), 'usage.md', 'text/markdown'),
      ),
    );
    const findingsLabel = createEl('label');
    findingsLabel.append(onlyFindings, ` ${t('ref.use.onlyFindings')}`);
    parts.push(
      el('h4', 'ref-h', t('ref.use.pairs')),
      el('p', 'ref-hint', t('ref.use.pairs.hint')),
      findingsLabel,
      shown.length === 0 ? el('p', undefined, t('ref.review.none')) : pairs.table,
      ...(shown.length > ROW_LIMIT ? [el('p', 'ref-hint', t('ref.review.more'))] : []),
      exportBox,
    );
    result.replaceChildren(...parts);
  };
  onlyFindings.addEventListener('change', render);

  const scan = (texts: string[]): void => {
    const usage = scanInstanceStructure(texts);
    env.usage.current = usage;
    env.usage.texts = texts.slice(0, MAX_FILES);
    comparison = compareUsage(index, usage);
    render();
  };

  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-usage-project', multiple: '', size: '4' },
  });
  const fileInput = createEl('input', {
    attrs: {
      type: 'file',
      id: 'ref-usage-file',
      multiple: '',
      accept: '.xml,application/xml,text/xml',
    },
  });
  const projectWrap = el('div', 'ref-filter');
  projectWrap.append(
    createEl('label', { text: t('ref.val.fromProject'), attrs: { for: 'ref-usage-project' } }),
    projectSelect,
    textButton(t('ref.val.scan'), () => {
      const paths = Array.from(projectSelect.selectedOptions)
        .map((o) => o.value)
        .slice(0, MAX_FILES);
      void Promise.all(paths.map((p) => env.loadProjectText(p))).then((texts) =>
        scan(texts.filter((x): x is string => x !== undefined)),
      );
    }),
  );
  projectWrap.hidden = true;
  const fileWrap = el('div', 'ref-filter');
  fileWrap.append(
    createEl('label', { text: t('ref.val.fromFile'), attrs: { for: 'ref-usage-file' } }),
    fileInput,
    textButton(
      t('ref.val.scan'),
      () => {
        const files = Array.from(fileInput.files ?? [])
          .filter((f) => f.size <= MAX_FILE_BYTES)
          .slice(0, MAX_FILES);
        if (files.length === 0) {
          summary.textContent = t('ref.ver.noFile');
          return;
        }
        void Promise.all(files.map((f) => f.text())).then(scan);
      },
      'ref-usage-file-run',
    ),
    textButton(t('ref.val.clear'), () => {
      delete env.usage.current;
      delete env.usage.texts;
      comparison = undefined;
      render();
    }),
  );

  root.append(el('p', 'ref-hint', t('ref.use.hint')), projectWrap, fileWrap, summary, result);
  void env.listProjectInstances().then((paths) => {
    projectSelect.replaceChildren(
      ...paths.map((p) => createEl('option', { text: p, attrs: { value: p } })),
    );
    projectWrap.hidden = paths.length === 0;
  });
  if (env.usage.current !== undefined) comparison = compareUsage(index, env.usage.current);
  render();
  return { el: root, refresh: () => undefined };
}
