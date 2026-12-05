import { NOTE_MARKS, notesToCsv, notesToMarkdown, parseNoteSet, type NoteMark } from '@xmlens/core';
import { createEl } from '../dom';
import {
  ELEMENT_NAME_PREFIX,
  el,
  linkButton,
  row,
  tableOf,
  textButton,
  type RefEnv,
  type RefView,
} from './env';

/** Review ledger: every note with its mark, plus export (Markdown, CSV, JSON) and JSON import. */
export function createNotesView(env: RefEnv): RefView {
  const { t, index, notes } = env;
  const root = el('div', 'ref-pane');
  const markLabels = Object.fromEntries(NOTE_MARKS.map((m) => [m, t(`ref.mark.${m}`)])) as Record<
    NoteMark,
    string
  >;
  const lineOf = (key: string): number | undefined => index.byKey.get(key)?.line;
  const ctx = {
    title: t('ref.notes.reportTitle'),
    markLabels,
    describeKey: env.describeKey,
    lineOf,
    lineLabel: t('ref.fact.lineLabel'),
  };

  const refresh = (): void => {
    const filterId = 'ref-notes-filter';
    const label = createEl('label', { text: t('ref.notes.filter'), attrs: { for: filterId } });
    const filter = createEl('select', { className: 'tb-select', attrs: { id: filterId } });
    filter.appendChild(createEl('option', { text: t('ref.notes.all'), attrs: { value: '' } }));
    for (const m of NOTE_MARKS)
      filter.appendChild(createEl('option', { text: markLabels[m], attrs: { value: m } }));
    const { table, body } = tableOf(
      [
        t('ref.col.item'),
        t('ref.col.mark'),
        t('ref.col.memo'),
        t('ref.col.line'),
        t('ref.col.actions'),
      ],
      t('ref.notes.table'),
    );
    const empty = el('p', undefined, t('ref.notes.empty'));
    const render = (): void => {
      const shown = notes.list().filter((n) => filter.value === '' || n.mark === filter.value);
      body.replaceChildren(
        ...shown.map((n) => {
          const key = n.key;
          const target = key.startsWith(ELEMENT_NAME_PREFIX)
            ? key.slice(ELEMENT_NAME_PREFIX.length)
            : undefined;
          const item = linkButton(env.describeKey(key), () =>
            target !== undefined ? env.openName(target) : env.openDecl(key),
          );
          const del = textButton(t('ref.note.delete'), () => {
            notes.remove(key);
          });
          return row(item, markLabels[n.mark], n.text, String(lineOf(key) ?? ''), del);
        }),
      );
      table.hidden = shown.length === 0;
      empty.hidden = shown.length > 0;
    };
    filter.addEventListener('change', render);
    render();

    const actions = el('div', 'ref-actions');
    const hasNotes = notes.list().length > 0;
    const stamp = new Date().toISOString().slice(0, 10);
    const mdBtn = textButton(t('ref.notes.exportMd'), () =>
      env.download(
        notesToMarkdown(notes.list(), ctx),
        `schema-review-${stamp}.md`,
        'text/markdown',
      ),
    );
    const csvBtn = textButton(t('ref.notes.exportCsv'), () =>
      env.download(
        notesToCsv(notes.list(), ctx, [
          t('ref.col.key'),
          t('ref.col.item'),
          t('ref.col.mark'),
          t('ref.col.memo'),
          t('ref.col.line'),
          t('ref.col.updated'),
        ]),
        `schema-review-${stamp}.csv`,
        'text/csv',
      ),
    );
    const jsonBtn = textButton(t('ref.notes.exportJson'), () =>
      env.download(notes.toJson(), `schema-review-${stamp}.json`, 'application/json'),
    );
    const importBtn = textButton(t('ref.notes.import'), () => {
      void env.requestImport().then((text) => {
        if (text === undefined) return;
        const set = parseNoteSet(text);
        if (set === undefined) {
          env.say(t('ref.notes.importFailed'));
          return;
        }
        notes.merge(set.notes);
        env.say(t('ref.notes.imported', { count: set.notes.length }));
      });
    });
    mdBtn.disabled = csvBtn.disabled = jsonBtn.disabled = !hasNotes;
    actions.append(mdBtn, csvBtn, jsonBtn, importBtn);
    root.replaceChildren(
      el('p', 'ref-hint', t('ref.notes.hint')),
      el('p', 'ref-location', env.notesLocation),
      el('div', 'ref-filter'),
      actions,
      empty,
      table,
    );
    (root.children[2] as HTMLElement).append(label, filter);
  };
  notes.subscribe(refresh);
  refresh();
  return { el: root, refresh };
}
