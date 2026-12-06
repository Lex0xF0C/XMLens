import {
  buildXsdIndex,
  diffXsdVersions,
  prepareXsdReview,
  reviewWeaknesses,
  type VersionDiffEntry,
  type VersionDiffStatus,
  type XsdIndex,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Compares an earlier version of the schema (a Project file or files from disk) with the schema in
 * the active tab, declaration by declaration. Nothing is uploaded; files are read in memory.
 */
export function createVersionsView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane');
  const summary = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const result = el('div');

  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'ref-ver-project' },
  });
  const projectWrap = el('div', 'ref-filter');
  projectWrap.append(
    createEl('label', { text: t('ref.ver.fromProject'), attrs: { for: 'ref-ver-project' } }),
    projectSelect,
    textButton(
      t('ref.ver.compare'),
      () => {
        if (projectSelect.value === '') return;
        void env.loadProjectSchema(projectSelect.value).then((loaded) => {
          if (loaded === undefined) summary.textContent = t('ref.ver.loadFailed');
          else run(loaded.text, loaded.additional, projectSelect.value);
        });
      },
      'ref-ver-project-run',
    ),
  );
  projectWrap.hidden = true;

  const mainInput = createEl('input', {
    attrs: { type: 'file', id: 'ref-ver-file', accept: '.xsd,.xml,application/xml,text/xml' },
  });
  const extraInput = createEl('input', {
    attrs: {
      type: 'file',
      id: 'ref-ver-extra',
      multiple: '',
      accept: '.xsd,.xml,application/xml,text/xml',
    },
  });
  const readText = async (f: File): Promise<string | undefined> =>
    f.size > MAX_FILE_BYTES ? undefined : f.text().catch(() => undefined);
  const fileWrap = el('div', 'ref-filter');
  fileWrap.append(
    createEl('label', { text: t('ref.ver.fromFile'), attrs: { for: 'ref-ver-file' } }),
    mainInput,
    createEl('label', { text: t('ref.ver.extraFiles'), attrs: { for: 'ref-ver-extra' } }),
    extraInput,
    textButton(
      t('ref.ver.compare'),
      () => {
        const file = mainInput.files?.[0];
        if (file === undefined) {
          summary.textContent = t('ref.ver.noFile');
          return;
        }
        void (async () => {
          const text = await readText(file);
          const extras: string[] = [];
          for (const f of Array.from(extraInput.files ?? [])) {
            const x = await readText(f);
            if (x !== undefined) extras.push(x);
          }
          if (text === undefined) summary.textContent = t('ref.ver.loadFailed');
          else run(text, extras, file.name);
        })();
      },
      'ref-ver-file-run',
    ),
  );

  root.append(el('p', 'ref-hint', t('ref.ver.hint')), projectWrap, fileWrap, summary, result);

  const fieldText = (v: string | undefined): string => v ?? t('ref.compare.absent');
  const detailRows = (e: VersionDiffEntry): HTMLElement => {
    const { table, body } = tableOf(
      [t('ref.ver.col.what'), t('ref.ver.col.before'), t('ref.ver.col.after')],
      env.describeKey(e.key),
    );
    for (const f of e.fields) {
      body.appendChild(row(t(`ref.ver.field.${f.field}`), fieldText(f.before), fieldText(f.after)));
    }
    for (const m of e.members) {
      const label = `${t(`ref.ver.section.${m.section}`)}: ${m.section === 'attributes' ? '@' : ''}${m.row.name}`;
      const side = (s: typeof m.row.a): string =>
        s === undefined
          ? t('ref.compare.absent')
          : [
              s.type,
              s.occurrence,
              s.use === undefined
                ? undefined
                : t(s.use === 'required' ? 'ref.required' : 'ref.optional'),
              s.constraints,
            ]
              .filter((x): x is string => x !== undefined && x !== '')
              .join('  ');
      body.appendChild(row(label, side(m.row.a), side(m.row.b)));
    }
    return table;
  };

  const run = (text: string, additional: string[], label: string): void => {
    const built = buildXsdIndex(text, { additionalSchemas: additional });
    if (!built.ok) {
      summary.textContent = t(`diagram.error.${built.reason}`);
      result.replaceChildren();
      return;
    }
    const old: XsdIndex = built.index;
    const diff = diffXsdVersions(old, index);
    env.changed.status.clear();
    env.changed.label = label;
    for (const e of diff.entries)
      if (e.status !== 'removed') env.changed.status.set(e.key, e.status);
    summary.textContent = t('ref.ver.summary', {
      name: label,
      added: diff.counts.added,
      removed: diff.counts.removed,
      changed: diff.counts.changed,
      unchanged: diff.counts.unchanged,
    });
    const parts: Node[] = [];
    if (diff.namespace !== undefined) {
      parts.push(
        el(
          'p',
          'ref-hint',
          t('ref.ver.namespace', { before: diff.namespace.before, after: diff.namespace.after }),
        ),
      );
    }
    if (diff.sameNamespace !== undefined) {
      parts.push(
        el('p', 'ref-warn', t('ref.ver.sameNamespace', { namespace: diff.sameNamespace })),
      );
    }
    for (const [side, xsd] of [
      [t('ref.ver.side.current'), env.schemaText()],
      [t('ref.ver.side.compared'), text],
    ] as const) {
      const prepared = prepareXsdReview(xsd);
      if (!prepared.ok) continue;
      const fixed = reviewWeaknesses(prepared.input, { enabled: ['fixedVersion'] }).fixedVersion;
      for (const spot of fixed?.spots ?? []) {
        parts.push(
          el(
            'p',
            'ref-warn',
            t('ref.ver.fixedMismatch', {
              side,
              fixed: spot.evidence[0].replace(/^fixed="|"$/g, ''),
              name: spot.name,
              line: spot.line,
              version: fixed?.namespaceVersion ?? '',
            }),
          ),
        );
      }
    }
    for (const status of [
      'added',
      'removed',
      'changed',
    ] as const satisfies readonly VersionDiffStatus[]) {
      const list = diff.entries.filter((e) => e.status === status);
      if (list.length === 0) continue;
      const section = el('section', 'ref-section');
      section.dataset['status'] = status;
      section.appendChild(el('h4', 'ref-h', `${t(`ref.ver.${status}`)} (${list.length})`));
      if (status === 'changed') {
        for (const e of list) {
          section.append(el('h5', 'ref-h', env.describeKey(e.key)), detailRows(e));
        }
      } else {
        const ul = el('ul');
        for (const e of list) ul.appendChild(el('li', undefined, env.describeKey(e.key)));
        section.appendChild(ul);
      }
      parts.push(section);
    }
    if (parts.length === 0) parts.push(el('p', undefined, t('ref.ver.noDiff')));
    result.replaceChildren(...parts);
  };

  const loadProjectChoices = (): void => {
    void env.listProjectSchemas().then((paths) => {
      projectSelect.replaceChildren(
        ...paths.map((p) => createEl('option', { text: p, attrs: { value: p } })),
      );
      projectWrap.hidden = paths.length === 0;
    });
  };
  loadProjectChoices();

  return { el: root, refresh: loadProjectChoices };
}
