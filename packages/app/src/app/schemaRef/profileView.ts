import {
  buildProfileTable,
  buildXsdIndex,
  tableToCsv,
  tableToMarkdown,
  type ProfileCell,
  type ProfileColumn,
  type ProfileDiff,
  type ProfileRow,
  type XsdIndex,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ROW_LIMIT = 400;

/**
 * Conformance table: the current schema and any number of other schemas (Project files or local
 * files) side by side. The reference column is chosen by the reader; every other column shows what
 * it allows beyond the reference and what it forbids. Only names, occurrence, and relative order
 * are compared, never the full content-model language (stated in the hint).
 */
export function createProfileView(env: RefEnv): RefView {
  const { t } = env;
  const root = el('div', 'ref-pane');
  const columns: ProfileColumn[] = [{ label: t('ref.ver.side.current'), index: env.index }];
  let referenceAt = 0;

  const summary = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const result = el('div');
  const columnList = el('ul', 'ref-profile-columns');

  const refSelect = createEl('select', { className: 'tb-select', attrs: { id: 'ref-prof-ref' } });
  const kindSelect = createEl('select', { className: 'tb-select', attrs: { id: 'ref-prof-kind' } });
  kindSelect.append(
    createEl('option', { text: t('ref.prof.kind.complexType'), attrs: { value: 'complexType' } }),
    createEl('option', { text: t('ref.prof.kind.elementName'), attrs: { value: 'elementName' } }),
  );
  const onlyDiff = createEl('input', { attrs: { type: 'checkbox', id: 'ref-prof-diff' } });
  onlyDiff.checked = true;

  const ordered = (): ProfileColumn[] => [
    columns[referenceAt] as ProfileColumn,
    ...columns.filter((_, i) => i !== referenceAt),
  ];

  const cellText = (c: ProfileCell): string =>
    !c.present
      ? t('ref.compare.absent')
      : [
          t('ref.prof.counts', { children: c.children.length, attributes: c.attributes.length }),
          c.derivation === undefined ? '' : t(`ref.prof.derivation.${c.derivation}`),
          c.typeLabels.length > 0 ? c.typeLabels.join(', ') : '',
        ]
          .filter((x) => x !== '')
          .join('; ');

  const diffText = (d: ProfileDiff): string => {
    if (d.status === 'absent' || d.status === 'onlyHere') return t(`ref.prof.status.${d.status}`);
    const parts: string[] = [t(`ref.prof.status.${d.status}`)];
    const add = (key: Parameters<typeof t>[0], list: readonly string[]): void => {
      if (list.length > 0) parts.push(`${t(key)}: ${list.join(', ')}`);
    };
    add('ref.prof.extraChildren', d.extraChildren);
    add('ref.prof.extraAttributes', d.extraAttributes);
    add('ref.prof.looser', d.looser);
    if (d.wildcardAdded) parts.push(t('ref.prof.wildcardAdded'));
    add('ref.prof.removedChildren', d.removedChildren);
    add('ref.prof.removedAttributes', d.removedAttributes);
    add('ref.prof.tighter', d.tighter);
    if (d.orderDiffers) parts.push(t('ref.prof.orderDiffers'));
    return parts.join('; ');
  };

  const render = (): void => {
    columnList.replaceChildren(
      ...columns.map((c, i) => {
        const li = el('li');
        li.append(c.label);
        if (i > 0) {
          li.append(
            ' ',
            textButton(t('ref.prof.remove'), () => {
              columns.splice(i, 1);
              if (referenceAt >= columns.length) referenceAt = 0;
              else if (referenceAt > i) referenceAt -= 1;
              render();
            }),
          );
        }
        return li;
      }),
    );
    refSelect.replaceChildren(
      ...columns.map((c, i) => createEl('option', { text: c.label, attrs: { value: String(i) } })),
    );
    refSelect.value = String(referenceAt);

    const cols = ordered();
    if (cols.length < 2) {
      summary.textContent = t('ref.prof.needTwo');
      result.replaceChildren();
      return;
    }
    const table = buildProfileTable(cols);
    const kind = kindSelect.value as ProfileRow['kind'];
    const rows = table.rows.filter(
      (r) =>
        r.kind === kind &&
        (!onlyDiff.checked ||
          r.diffs.some(
            (d) => d.status !== 'same' && !(d.status === 'absent' && !r.cells[0]?.present),
          )),
    );
    summary.textContent = t('ref.prof.summary', {
      rows: rows.length,
      beyond: table.counts.beyond,
      narrower: table.counts.narrower,
    });
    const heads = [
      t('ref.prof.col.name'),
      `${t('ref.prof.col.reference')}: ${cols[0]?.label ?? ''}`,
    ];
    for (const c of cols.slice(1)) heads.push(c.label);
    const text = rows.map((r) => [
      r.name,
      cellText(r.cells[0] as ProfileCell),
      ...r.diffs.map(diffText),
    ]);
    const { table: dom, body } = tableOf(heads, t('ref.tab.profile'));
    text.slice(0, ROW_LIMIT).forEach((cells, i) => {
      const r = rows[i] as ProfileRow;
      const tr = row(...cells);
      r.diffs.forEach((d, k) => {
        const td = tr.children[k + 2] as HTMLElement | undefined;
        if (td !== undefined && d.status === 'beyond') td.className = 'ref-prof-beyond';
      });
      body.appendChild(tr);
    });
    const exports = el('p', 'ref-filter');
    exports.append(
      textButton(t('ref.ext.exportCsv'), () =>
        env.download(tableToCsv(heads, text, { bom: true }), 'conformance.csv', 'text/csv'),
      ),
      textButton(t('ref.ext.exportMd'), () =>
        env.download(tableToMarkdown(heads, text), 'conformance.md', 'text/markdown'),
      ),
    );
    const parts: Node[] = [
      el('p', 'ref-hint', t('ref.prof.limits')),
      rows.length === 0 ? el('p', undefined, t('ref.review.none')) : dom,
      exports,
    ];
    if (rows.length > ROW_LIMIT || table.truncated)
      parts.push(el('p', 'ref-hint', t('ref.review.more')));
    if (kind === 'elementName' && table.typeSwaps.length > 0) {
      parts.push(el('h4', 'ref-h', `${t('ref.prof.typeSwaps')} (${table.typeSwaps.length})`));
      const sw = tableOf(
        [t('ref.prof.col.name'), ...cols.map((c) => c.label)],
        t('ref.prof.typeSwaps'),
      );
      for (const s of table.typeSwaps.slice(0, ROW_LIMIT)) {
        sw.body.appendChild(
          row(s.name, ...s.labels.map((l) => (l.length === 0 ? '—' : l.join(', ')))),
        );
      }
      parts.push(sw.table);
    }
    result.replaceChildren(...parts);
  };

  const add = (text: string, additional: string[], label: string): void => {
    const built = buildXsdIndex(text, { additionalSchemas: additional });
    if (!built.ok) {
      summary.textContent = t(`diagram.error.${built.reason}`);
      return;
    }
    const index: XsdIndex = built.index;
    columns.push({ label, index });
    render();
  };

  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-prof-project' },
  });
  const projectWrap = el('div', 'ref-filter');
  projectWrap.append(
    createEl('label', { text: t('ref.prof.fromProject'), attrs: { for: 'ref-prof-project' } }),
    projectSelect,
    textButton(t('ref.prof.add'), () => {
      if (projectSelect.value === '') return;
      void env.loadProjectSchema(projectSelect.value).then((loaded) => {
        if (loaded === undefined) summary.textContent = t('ref.ver.loadFailed');
        else add(loaded.text, loaded.additional, projectSelect.value);
      });
    }),
  );
  projectWrap.hidden = true;
  const fileInput = createEl('input', {
    attrs: { type: 'file', id: 'ref-prof-file', accept: '.xsd,.xml,application/xml,text/xml' },
  });
  const fileWrap = el('div', 'ref-filter');
  fileWrap.append(
    createEl('label', { text: t('ref.prof.fromFile'), attrs: { for: 'ref-prof-file' } }),
    fileInput,
    textButton(
      t('ref.prof.add'),
      () => {
        const f = fileInput.files?.[0];
        if (f === undefined) {
          summary.textContent = t('ref.ver.noFile');
          return;
        }
        if (f.size > MAX_FILE_BYTES) {
          summary.textContent = t('ref.ver.loadFailed');
          return;
        }
        void f.text().then((text) => add(text, [], f.name));
      },
      'ref-prof-file-run',
    ),
  );

  refSelect.addEventListener('change', () => {
    referenceAt = Number(refSelect.value);
    render();
  });
  kindSelect.addEventListener('change', render);
  onlyDiff.addEventListener('change', render);
  const controls = el('div', 'ref-filter');
  const lbl = (text: string, id: string, ctl: HTMLElement): HTMLElement[] => [
    createEl('label', { text, attrs: { for: id } }),
    ctl,
  ];
  const diffLabel = createEl('label');
  diffLabel.append(onlyDiff, ` ${t('ref.prof.onlyDiff')}`);
  controls.append(
    ...lbl(t('ref.prof.reference'), 'ref-prof-ref', refSelect),
    ...lbl(t('ref.prof.rows'), 'ref-prof-kind', kindSelect),
    diffLabel,
  );

  root.append(
    el('p', 'ref-hint', t('ref.prof.hint')),
    columnList,
    projectWrap,
    fileWrap,
    controls,
    summary,
    result,
  );
  render();
  void env.listProjectSchemas().then((paths) => {
    projectSelect.replaceChildren(
      ...paths.map((p) => createEl('option', { text: p, attrs: { value: p } })),
    );
    projectWrap.hidden = paths.length === 0;
  });
  return { el: root, refresh: () => undefined };
}
