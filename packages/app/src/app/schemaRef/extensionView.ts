import {
  buildXsdIndex,
  compareExtensionPoints,
  extensionImpact,
  findExtensionPoints,
  tableToCsv,
  tableToMarkdown,
  type ExtensionPath,
  type XsdIndex,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ROW_LIMIT = 300;

/**
 * Extension points: where content the schema does not name may be written (`xs:any`,
 * `xs:anyAttribute`, untyped content, generic named elements), per declaration, optionally beside
 * another schema to show which paths it closes. Read from the written structure only.
 */
export function createExtensionView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane');
  const summary = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const result = el('div');
  const impactBox = el('div');
  impactBox.setAttribute('aria-live', 'polite');
  let compared: { readonly label: string; readonly index: XsdIndex } | undefined;

  const pathText = (paths: readonly ExtensionPath[]): string =>
    paths.length === 0
      ? '—'
      : paths.map((p) => `${t(`ref.ext.kind.${p.kind}`)}: ${p.detail}`).join('; ');

  const showImpact = (key: string): void => {
    const r = extensionImpact(index, key);
    const parts: Node[] = [
      el('h4', 'ref-h', t('ref.ext.impact.title', { name: env.describeKey(key) })),
    ];
    if (r.affected.length === 0) parts.push(el('p', undefined, t('ref.review.none')));
    else {
      const ul = el('ul');
      for (const a of r.affected.slice(0, ROW_LIMIT)) {
        const li = el('li');
        li.append(
          linkButton(env.describeKey(a.key), () => env.openDecl(a.key)),
          ` (${t('ref.ext.impact.distance', { distance: a.distance })})`,
        );
        ul.appendChild(li);
      }
      parts.push(ul);
    }
    impactBox.replaceChildren(...parts);
  };

  const exportRow = (headers: string[], rows: string[][], base: string): HTMLElement => {
    const box = el('p', 'ref-filter');
    box.append(
      textButton(t('ref.ext.exportCsv'), () =>
        env.download(tableToCsv(headers, rows, { bom: true }), `${base}.csv`, 'text/csv'),
      ),
      textButton(t('ref.ext.exportMd'), () =>
        env.download(tableToMarkdown(headers, rows), `${base}.md`, 'text/markdown'),
      ),
    );
    return box;
  };

  const render = (): void => {
    impactBox.replaceChildren();
    const parts: Node[] = [];
    if (compared === undefined) {
      const pts = findExtensionPoints(index);
      summary.textContent = t('ref.ext.summary', { count: pts.length });
      if (pts.length === 0) parts.push(el('p', undefined, t('ref.review.none')));
      else {
        const heads = [t('ref.review.col.declaration'), t('ref.ext.col.paths')];
        const { table, body } = tableOf(heads, t('ref.tab.extension'));
        for (const p of pts.slice(0, ROW_LIMIT)) {
          body.appendChild(
            row(
              linkButton(env.describeKey(p.key), () => showImpact(p.key), t('ref.ext.impact.hint')),
              pathText(p.paths),
            ),
          );
        }
        parts.push(table);
        parts.push(
          exportRow(
            heads,
            pts.map((p) => [env.describeKey(p.key), pathText(p.paths)]),
            'extension-points',
          ),
        );
      }
    } else {
      const rows = compareExtensionPoints([
        { label: compared.label, index: compared.index },
        { label: t('ref.ver.side.current'), index },
      ]);
      const changed = rows.filter(
        (r) => (r.closed[0]?.length ?? 0) > 0 || (r.opened[0]?.length ?? 0) > 0,
      );
      summary.textContent = t('ref.ext.compareSummary', {
        name: compared.label,
        total: rows.length,
        changed: changed.length,
      });
      const heads = [
        t('ref.review.col.declaration'),
        t('ref.ext.col.reference', { name: compared.label }),
        t('ref.ext.col.current'),
        t('ref.ext.col.closed'),
        t('ref.ext.col.added'),
      ];
      const text = rows.map((r) => [
        env.describeKey(r.key),
        r.cells[0]?.present === true ? pathText(r.cells[0].paths) : t('ref.compare.absent'),
        r.cells[1]?.present === true ? pathText(r.cells[1].paths) : t('ref.compare.absent'),
        pathText(r.closed[0] ?? []),
        pathText(r.opened[0] ?? []),
      ]);
      const { table, body } = tableOf(heads, t('ref.tab.extension'));
      rows.slice(0, ROW_LIMIT).forEach((r, i) => {
        const cells = text[i] as string[];
        body.appendChild(
          row(
            linkButton(cells[0] as string, () => showImpact(r.key), t('ref.ext.impact.hint')),
            ...cells.slice(1),
          ),
        );
      });
      parts.push(el('p', 'ref-hint', t('ref.ext.compareHint')), table);
      parts.push(exportRow(heads, text, 'extension-points-compare'));
    }
    result.replaceChildren(...parts);
  };

  const run = (text: string, additional: string[], label: string): void => {
    const built = buildXsdIndex(text, { additionalSchemas: additional });
    if (!built.ok) {
      summary.textContent = t(`diagram.error.${built.reason}`);
      return;
    }
    compared = { label, index: built.index };
    render();
  };

  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-ext-project' },
  });
  const projectWrap = el('div', 'ref-filter');
  projectWrap.append(
    createEl('label', { text: t('ref.ext.fromProject'), attrs: { for: 'ref-ext-project' } }),
    projectSelect,
    textButton(t('ref.ext.compare'), () => {
      if (projectSelect.value === '') return;
      void env.loadProjectSchema(projectSelect.value).then((loaded) => {
        if (loaded === undefined) summary.textContent = t('ref.ver.loadFailed');
        else run(loaded.text, loaded.additional, projectSelect.value);
      });
    }),
  );
  projectWrap.hidden = true;

  const fileInput = createEl('input', {
    attrs: { type: 'file', id: 'ref-ext-file', accept: '.xsd,.xml,application/xml,text/xml' },
  });
  const fileWrap = el('div', 'ref-filter');
  fileWrap.append(
    createEl('label', { text: t('ref.ext.fromFile'), attrs: { for: 'ref-ext-file' } }),
    fileInput,
    textButton(t('ref.ext.compare'), () => {
      const f = fileInput.files?.[0];
      if (f === undefined) {
        summary.textContent = t('ref.ver.noFile');
        return;
      }
      if (f.size > MAX_FILE_BYTES) {
        summary.textContent = t('ref.ver.loadFailed');
        return;
      }
      void f.text().then((text) => run(text, [], f.name));
    }),
    textButton(t('ref.ext.clear'), () => {
      compared = undefined;
      render();
    }),
  );

  root.append(
    el('p', 'ref-hint', t('ref.ext.hint')),
    projectWrap,
    fileWrap,
    summary,
    result,
    impactBox,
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
