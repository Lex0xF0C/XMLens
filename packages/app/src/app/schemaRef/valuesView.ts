import {
  listEnumerationTypes,
  reconcileVocabulary,
  scanAttributeValues,
  tableToCsv,
  tableToMarkdown,
  type AttributeUsage,
  type VocabularyReport,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 200;
const ROW_LIMIT = 300;

/**
 * Controlled vocabularies: every `xs:enumeration` of the schema (and of included/imported
 * documents), optionally against the attribute values used in instance documents. Shows enumerated
 * values that are never used and used values that are not enumerated, and the includes/imports of
 * the Project schema that could not be found. Matching is by attribute name.
 */
export function createValuesView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane');
  const types = listEnumerationTypes(index);
  const summary = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const missing = el('div', 'ref-missing');
  const result = el('div');
  let usage: AttributeUsage | undefined;
  let scanned = 0;

  const onlyImported = createEl('input', { attrs: { type: 'checkbox', id: 'ref-val-imported' } });

  const statusOf = (count: number): string =>
    usage === undefined ? '' : count > 0 ? t('ref.val.used') : t('ref.val.unused');

  const render = (): void => {
    const shown = types.filter((x) => !onlyImported.checked || !x.inMain);
    const reports: VocabularyReport[] = reconcileVocabulary(shown, usage ?? new Map());
    summary.textContent =
      usage === undefined
        ? t('ref.val.summary', { count: shown.length })
        : t('ref.val.summaryScanned', { count: shown.length, files: scanned });
    const flat: string[][] = [];
    const parts: Node[] = [];
    if (reports.length === 0) parts.push(el('p', undefined, t('ref.review.none')));
    for (const r of reports) {
      const attrs =
        r.type.attributes.length === 0 ? '—' : r.type.attributes.map((a) => `@${a}`).join(', ');
      parts.push(
        el('h4', 'ref-h', `${r.type.name}${r.type.inMain ? '' : ` (${t('ref.val.imported')})`}`),
        el('p', 'ref-hint', t('ref.val.attributes', { attributes: attrs })),
      );
      const heads = [t('ref.val.col.value'), t('ref.val.col.count'), t('ref.val.col.status')];
      const { table, body } = tableOf(heads, r.type.name);
      for (const v of r.values.slice(0, ROW_LIMIT)) {
        const status = statusOf(v.count);
        body.appendChild(row(v.value, usage === undefined ? '—' : String(v.count), status));
        flat.push([r.type.name, v.value, usage === undefined ? '' : String(v.count), status]);
      }
      for (const v of r.notListed.slice(0, ROW_LIMIT)) {
        const status = t('ref.val.notListed');
        const tr = row(v.value, String(v.count), status);
        tr.className = 'ref-val-notlisted';
        body.appendChild(tr);
        flat.push([r.type.name, v.value, String(v.count), status]);
      }
      parts.push(table);
    }
    if (flat.length > 0) {
      const heads = [
        t('ref.val.col.type'),
        t('ref.val.col.value'),
        t('ref.val.col.count'),
        t('ref.val.col.status'),
      ];
      const box = el('p', 'ref-filter');
      box.append(
        textButton(t('ref.ext.exportCsv'), () =>
          env.download(tableToCsv(heads, flat, { bom: true }), 'vocabularies.csv', 'text/csv'),
        ),
        textButton(t('ref.ext.exportMd'), () =>
          env.download(tableToMarkdown(heads, flat), 'vocabularies.md', 'text/markdown'),
        ),
      );
      parts.push(box);
    }
    result.replaceChildren(...parts);
  };

  const scan = (texts: string[]): void => {
    const names = new Set(types.flatMap((x) => x.attributes));
    const r = scanAttributeValues(texts, names);
    usage = r.usage;
    scanned = r.scanned;
    render();
    if (r.skipped > 0) {
      summary.textContent += ` ${t('ref.val.skipped', { count: r.skipped })}`;
    }
  };

  const instanceSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-val-project', multiple: '', size: '4' },
  });
  const projectWrap = el('div', 'ref-filter');
  projectWrap.append(
    createEl('label', { text: t('ref.val.fromProject'), attrs: { for: 'ref-val-project' } }),
    instanceSelect,
    textButton(t('ref.val.scan'), () => {
      const paths = Array.from(instanceSelect.selectedOptions)
        .map((o) => o.value)
        .slice(0, MAX_FILES);
      void Promise.all(paths.map((p) => env.loadProjectText(p))).then((texts) =>
        scan(texts.filter((x): x is string => x !== undefined)),
      );
    }),
  );
  projectWrap.hidden = true;

  const fileInput = createEl('input', {
    attrs: {
      type: 'file',
      id: 'ref-val-file',
      multiple: '',
      accept: '.xml,application/xml,text/xml',
    },
  });
  const fileWrap = el('div', 'ref-filter');
  fileWrap.append(
    createEl('label', { text: t('ref.val.fromFile'), attrs: { for: 'ref-val-file' } }),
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
      'ref-val-file-run',
    ),
    textButton(t('ref.val.clear'), () => {
      usage = undefined;
      render();
    }),
  );
  const importedLabel = createEl('label');
  importedLabel.append(onlyImported, ` ${t('ref.val.onlyImported')}`);
  onlyImported.addEventListener('change', render);

  const renderMissing = (
    refs: { ref: string; from: string; kind: string; reason: string }[],
  ): void => {
    if (refs.length === 0) {
      missing.replaceChildren();
      return;
    }
    const ul = el('ul', 'ref-missing-list');
    for (const r of refs.slice(0, ROW_LIMIT)) {
      ul.appendChild(
        el(
          'li',
          'ref-missing-item',
          t('ref.val.missingItem', { ref: r.ref, from: r.from, reason: r.reason }),
        ),
      );
    }
    missing.replaceChildren(el('h4', 'ref-h', `${t('ref.val.missing')} (${refs.length})`), ul);
  };

  root.append(
    el('p', 'ref-hint', t('ref.val.hint')),
    missing,
    importedLabel,
    projectWrap,
    fileWrap,
    summary,
    result,
  );
  render();
  void env.unresolvedImports().then(renderMissing);
  void env.listProjectInstances().then((paths) => {
    instanceSelect.replaceChildren(
      ...paths.map((p) => createEl('option', { text: p, attrs: { value: p } })),
    );
    projectWrap.hidden = paths.length === 0;
  });
  return { el: root, refresh: () => undefined };
}
