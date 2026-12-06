import {
  buildValidationMatrix,
  tableToCsv,
  tableToMarkdown,
  type MatrixCell,
  type MatrixResult,
} from '@xmlens/core';
import type { MatrixSchemaSource } from '../../xsd/validationMatrix';
import { createEl } from '../dom';
import { el, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const MAX_INSTANCES = 100;
const MAX_SCHEMAS = 6;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Validation matrix: the same instance documents validated against several schemas, with the
 * differences listed (valid in one schema but not another, invalid in all, valid in all). Schemas
 * come from the Project or from local files; instances from the Project or local files. Selections
 * live on this screen only and are not stored in the Project.
 */
export function createMatrixView(env: RefEnv): RefView {
  const { t } = env;
  const root = el('div', 'ref-pane');
  const status = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const result = el('div');
  let cancelled = false;
  let running = false;

  const projectSchemas = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-mat-schemas', multiple: '', size: '4' },
  });
  const projectInstances = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-mat-instances', multiple: '', size: '4' },
  });
  const localSchemas = createEl('input', {
    attrs: { type: 'file', id: 'ref-mat-schema-files', multiple: '', accept: '.xsd,.xml' },
  });
  const localInstances = createEl('input', {
    attrs: { type: 'file', id: 'ref-mat-instance-files', multiple: '', accept: '.xml' },
  });

  const statusText = (c: MatrixCell): string =>
    c.status === 'valid'
      ? t('ref.mat.status.valid')
      : `${t(`ref.mat.status.${c.status}`)}${c.errorCount > 0 ? ` (${c.errorCount})` : ''}`;

  const render = (m: MatrixResult): void => {
    const names = m.schemas;
    const heads = [t('ref.mat.col.instance'), ...names, t('ref.mat.col.summary')];
    const summaryOf = (r: MatrixResult['rows'][number]): string =>
      r.classification === 'allPass'
        ? t('ref.mat.class.allPass')
        : r.classification === 'allFail'
          ? t('ref.mat.class.allFail')
          : t('ref.mat.class.mixed', {
              passing: r.passing.map((i) => names[i]).join(', '),
              failing: r.failing.map((i) => names[i]).join(', '),
            });
    const text = m.rows.map((r) => [r.instance, ...r.cells.map(statusText), summaryOf(r)]);
    const { table, body } = tableOf(heads, t('ref.tab.matrix'));
    m.rows.forEach((r, i) => {
      const tr = row(...(text[i] as string[]));
      if (r.classification === 'mixed') tr.className = 'ref-mat-mixed';
      body.appendChild(tr);
    });
    status.textContent = t('ref.mat.summary', {
      all: m.counts.allPass,
      none: m.counts.allFail,
      mixed: m.counts.mixed,
    });
    const box = el('p', 'ref-filter');
    box.append(
      textButton(t('ref.ext.exportCsv'), () =>
        env.download(tableToCsv(heads, text, { bom: true }), 'validation-matrix.csv', 'text/csv'),
      ),
      textButton(t('ref.ext.exportMd'), () =>
        env.download(tableToMarkdown(heads, text), 'validation-matrix.md', 'text/markdown'),
      ),
    );
    result.replaceChildren(table, box);
  };

  const runBtn = textButton(
    t('ref.mat.run'),
    () => {
      if (running) return;
      void run();
    },
    'ref-mat-run',
  );
  const cancelBtn = textButton(t('ref.mat.cancel'), () => {
    cancelled = true;
    env.cancelMatrix();
  });
  cancelBtn.disabled = true;

  const run = async (): Promise<void> => {
    const schemas: MatrixSchemaSource[] = [];
    const labels: string[] = [];
    for (const o of Array.from(projectSchemas.selectedOptions)) {
      schemas.push({ kind: 'project', path: o.value });
      labels.push(o.value);
    }
    const localSchemaFiles = Array.from(localSchemas.files ?? []).filter(
      (f) => f.size <= MAX_FILE_BYTES,
    );
    for (const f of localSchemaFiles) {
      if (/\.xsd$/i.test(f.name)) {
        schemas.push({ kind: 'local', path: f.name });
        labels.push(f.name);
      }
    }
    const instances: { label: string; bytes: Uint8Array }[] = [];
    for (const o of Array.from(projectInstances.selectedOptions).slice(0, MAX_INSTANCES)) {
      const text = await env.loadProjectText(o.value);
      if (text !== undefined)
        instances.push({ label: o.value, bytes: new TextEncoder().encode(text) });
    }
    for (const f of Array.from(localInstances.files ?? [])) {
      if (instances.length >= MAX_INSTANCES) break;
      if (f.size > MAX_FILE_BYTES) continue;
      instances.push({ label: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    }
    if (schemas.length < 2 || instances.length === 0) {
      status.textContent = t('ref.mat.need');
      return;
    }
    if (schemas.length > MAX_SCHEMAS) {
      status.textContent = t('ref.mat.tooMany', { schemas: MAX_SCHEMAS, instances: MAX_INSTANCES });
      return;
    }
    const localFiles = await Promise.all(
      localSchemaFiles.map(async (f) => ({
        path: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
      })),
    );
    running = true;
    cancelled = false;
    runBtn.disabled = true;
    cancelBtn.disabled = false;
    try {
      const cells = await env.runMatrix({
        schemas,
        localFiles,
        instances,
        onProgress: (done, total) => {
          status.textContent = t('ref.mat.progress', { done, total });
        },
        isCancelled: () => cancelled,
      });
      render(
        buildValidationMatrix(
          labels,
          instances.map((i) => i.label),
          cells,
        ),
      );
      if (cancelled) status.textContent += ` ${t('ref.mat.cancelled')}`;
    } finally {
      running = false;
      runBtn.disabled = false;
      cancelBtn.disabled = true;
    }
  };

  const group = (...parts: [string, string, HTMLElement][]): HTMLElement => {
    const w = el('div', 'ref-filter');
    for (const [label, id, ctl] of parts) {
      w.append(createEl('label', { text: label, attrs: { for: id } }), ctl);
    }
    return w;
  };
  const projectBox = el('div');
  projectBox.hidden = true;
  projectBox.append(
    group(
      [t('ref.mat.projectSchemas'), 'ref-mat-schemas', projectSchemas],
      [t('ref.mat.projectInstances'), 'ref-mat-instances', projectInstances],
    ),
  );
  const buttons = el('div', 'ref-filter');
  buttons.append(runBtn, cancelBtn);
  root.append(
    el('p', 'ref-hint', t('ref.mat.hint', { schemas: MAX_SCHEMAS, instances: MAX_INSTANCES })),
    projectBox,
    group(
      [t('ref.mat.localSchemas'), 'ref-mat-schema-files', localSchemas],
      [t('ref.mat.localInstances'), 'ref-mat-instance-files', localInstances],
    ),
    buttons,
    status,
    result,
  );
  void Promise.all([env.listProjectSchemas(), env.listProjectInstances()]).then(([xsds, xmls]) => {
    projectSchemas.replaceChildren(
      ...xsds.map((p) => createEl('option', { text: p, attrs: { value: p } })),
    );
    projectInstances.replaceChildren(
      ...xmls.map((p) => createEl('option', { text: p, attrs: { value: p } })),
    );
    projectBox.hidden = xsds.length === 0 && xmls.length === 0;
  });
  return { el: root, refresh: () => undefined };
}
