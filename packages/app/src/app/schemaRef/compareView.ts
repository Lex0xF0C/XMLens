import {
  compareXsdDecls,
  findSimilarDecls,
  type CompareRow,
  type CompareSide,
  type XsdDecl,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const COMPARABLE = new Set(['element', 'complexType', 'simpleType', 'group', 'attributeGroup']);

/** Side-by-side comparison of two declarations, plus pairs of types with a similar shape. */
export function createCompareView(env: RefEnv): RefView & { select(key: string): void } {
  const { t, index } = env;
  const root = el('div', 'ref-pane');
  const decls = index.decls
    .filter((d) => COMPARABLE.has(d.kind))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

  const picker = (id: string, text: string) => {
    const wrap = el('div', 'ref-filter');
    const label = createEl('label', { text, attrs: { for: id } });
    const select = createEl('select', { className: 'tb-select', attrs: { id } });
    for (const d of decls) {
      select.appendChild(
        createEl('option', {
          text: `${t(`ref.kind.${d.kind}`)} ${d.name}`,
          attrs: { value: d.key },
        }),
      );
    }
    wrap.append(label, select);
    return { wrap, select };
  };
  const a = picker('ref-compare-a', t('ref.compare.a'));
  const b = picker('ref-compare-b', t('ref.compare.b'));
  const second = decls[1] ?? decls[0];
  if (decls[0] !== undefined) a.select.value = decls[0].key;
  if (second !== undefined) b.select.value = second.key;
  const swap = textButton(t('ref.compare.swap'), () => {
    const tmp = a.select.value;
    a.select.value = b.select.value;
    b.select.value = tmp;
    render();
  });
  const controls = el('div', 'ref-filter');
  controls.append(a.wrap, b.wrap, swap);
  const summary = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const result = el('div');
  const similar = el('section', 'ref-section');
  root.append(el('p', 'ref-hint', t('ref.compare.hint')), controls, summary, result, similar);

  const sideText = (s: CompareSide | undefined): string => {
    if (s === undefined) return t('ref.compare.absent');
    return [
      s.type,
      s.occurrence,
      s.use === undefined ? undefined : t(s.use === 'required' ? 'ref.required' : 'ref.optional'),
      s.constraints,
    ]
      .filter((x): x is string => x !== undefined && x !== '')
      .join('  ');
  };

  const rowsTable = (
    title: string,
    rows: readonly CompareRow[],
    prefix: string,
  ): HTMLElement | undefined => {
    if (rows.length === 0) return undefined;
    const { table, body } = tableOf([t('ref.col.name'), 'A', 'B', t('ref.compare.result')], title);
    for (const r of rows) {
      const tr = row(
        `${prefix}${r.name}`,
        sideText(r.a),
        sideText(r.b),
        t(`ref.compare.${r.status}`),
      );
      tr.dataset['status'] = r.status;
      body.appendChild(tr);
    }
    const s = el('section', 'ref-section');
    s.append(el('h4', 'ref-h', title), table);
    return s;
  };

  const render = (): void => {
    const da: XsdDecl | undefined = index.byKey.get(a.select.value);
    const db: XsdDecl | undefined = index.byKey.get(b.select.value);
    if (da === undefined || db === undefined) {
      result.replaceChildren(el('p', undefined, t('ref.compare.none')));
      summary.textContent = '';
      return;
    }
    const c = compareXsdDecls(da, db);
    summary.textContent = t('ref.compare.summary', {
      same: c.counts.same,
      differs: c.counts.differs,
      onlyA: c.counts.onlyA,
      onlyB: c.counts.onlyB,
    });
    const parts: Node[] = [];
    if (c.modelA !== undefined || c.modelB !== undefined) {
      const dl = el('dl', 'ref-facts');
      dl.append(
        el('dt', undefined, `A: ${t('ref.card.model')}`),
        el('dd', 'ref-model', c.modelA ?? t('ref.compare.absent')),
        el('dt', undefined, `B: ${t('ref.card.model')}`),
        el('dd', 'ref-model', c.modelB ?? t('ref.compare.absent')),
      );
      parts.push(dl);
    }
    for (const sec of [
      rowsTable(t('ref.card.children'), c.children, ''),
      rowsTable(t('ref.card.attributes'), c.attributes, '@'),
      rowsTable(t('ref.card.facets'), c.facets, ''),
    ]) {
      if (sec !== undefined) parts.push(sec);
    }
    if (parts.length === 0) parts.push(el('p', undefined, t('ref.compare.nothing')));
    result.replaceChildren(...parts);
  };

  const renderSimilar = (): void => {
    const pairs = findSimilarDecls(index);
    const parts: Node[] = [
      el('h4', 'ref-h', t('ref.compare.similar', { count: pairs.length })),
      el('p', 'ref-hint', t('ref.compare.similarHint')),
    ];
    if (pairs.length === 0) {
      parts.push(el('p', undefined, t('ref.compare.noSimilar')));
    } else {
      const { table, body } = tableOf(
        [
          t('ref.compare.a'),
          t('ref.compare.b'),
          t('ref.compare.similarity'),
          t('ref.compare.shared'),
        ],
        t('ref.compare.similar', { count: pairs.length }),
      );
      for (const p of pairs) {
        const open = linkButton(t('ref.compare.open'), () => {
          a.select.value = p.a;
          b.select.value = p.b;
          render();
        });
        body.appendChild(
          row(
            env.describeKey(p.a),
            env.describeKey(p.b),
            `${Math.round(p.similarity * 100)}%`,
            t('ref.compare.sharedCounts', { common: p.common, onlyA: p.onlyA, onlyB: p.onlyB }),
          ),
        );
        body.lastElementChild?.lastElementChild?.append(' ', open);
      }
      parts.push(table);
    }
    similar.replaceChildren(...parts);
  };

  for (const s of [a.select, b.select]) s.addEventListener('change', render);
  render();
  renderSimilar();
  return {
    el: root,
    refresh: () => {
      render();
    },
    select: (key: string) => {
      if (index.byKey.has(key) && COMPARABLE.has(index.byKey.get(key)?.kind ?? '')) {
        a.select.value = key;
        render();
      }
    },
  };
}
