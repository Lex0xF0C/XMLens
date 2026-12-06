import {
  analyzeReachability,
  suggestRootElements,
  type ReachItem,
  type ReachResult,
  type UnusedType,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const ROW_LIMIT = 300;

/**
 * Reachability: which global declarations can be reached from the root elements the reader names,
 * which cannot (nothing refers to them, or only unreachable declarations do), and which types no
 * declaration uses. Observations from the written structure only; `xsi:type` use is not followed.
 */
export function createReachView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane');
  const suggested = suggestRootElements(index);

  const input = createEl('input', {
    attrs: { id: 'ref-reach-roots', type: 'text', list: 'ref-reach-roots-list', size: '40' },
  });
  const list = createEl('datalist', { attrs: { id: 'ref-reach-roots-list' } });
  for (const n of [...index.decls.filter((d) => d.kind === 'element').map((d) => d.name)].sort()) {
    list.appendChild(createEl('option', { attrs: { value: n } }));
  }
  const result = el('div', 'ref-reach-result');
  result.setAttribute('aria-live', 'polite');

  const declLabel = (key: string): string => env.describeKey(key);
  const jump = (line: number | undefined, offset: number | undefined): Node =>
    line === undefined || offset === undefined
      ? document.createTextNode('')
      : linkButton(
          t('ref.review.line', { line }),
          () => env.jumpToOffset(offset),
          t('ref.review.jump'),
        );

  const cell = (key: string, name: string): Node =>
    linkButton(env.describeKey(key) || name, () => env.openDecl(key));

  const itemTable = (items: readonly ReachItem[], label: string): HTMLElement => {
    const { table, body } = tableOf(
      [
        t('ref.review.col.declaration'),
        t('ref.review.col.source'),
        t('ref.reach.col.referencedBy'),
      ],
      label,
    );
    for (const i of items.slice(0, ROW_LIMIT)) {
      body.appendChild(
        row(
          cell(i.key, i.name),
          jump(i.line, i.offset),
          i.referencedBy.length === 0 ? '—' : i.referencedBy.map(declLabel).join(', '),
        ),
      );
    }
    return table;
  };

  const unusedTable = (items: readonly UnusedType[]): HTMLElement => {
    const { table, body } = tableOf(
      [t('ref.review.col.declaration'), t('ref.review.col.source'), t('ref.reach.col.derived')],
      t('ref.reach.unused.title'),
    );
    for (const i of items.slice(0, ROW_LIMIT)) {
      body.appendChild(
        row(
          cell(i.key, i.name),
          jump(i.line, i.offset),
          i.derivedKeys.length === 0 ? '—' : i.derivedKeys.map(declLabel).join(', '),
        ),
      );
    }
    return table;
  };

  const render = (r: ReachResult): void => {
    const parts: Node[] = [];
    if (r.unknownRoots.length > 0) {
      parts.push(
        el('p', 'ref-warn', t('ref.reach.unknownRoots', { names: r.unknownRoots.join(', ') })),
      );
    }
    if (r.roots.length === 0) {
      parts.push(el('p', undefined, t('ref.reach.noRoots')));
    } else {
      parts.push(
        el(
          'p',
          'ref-count',
          t('ref.reach.summary', { reached: r.reachedCount, total: r.totalCount }),
        ),
      );
      const orphans = r.unreachable.filter((i) => i.category === 'orphan');
      const dependents = r.unreachable.filter((i) => i.category === 'dependsOnUnreachable');
      const section = (title: string, hint: string, items: readonly ReachItem[]): void => {
        parts.push(el('h4', 'ref-h', `${title} (${items.length})`), el('p', 'ref-hint', hint));
        parts.push(
          items.length === 0 ? el('p', undefined, t('ref.review.none')) : itemTable(items, title),
        );
      };
      section(t('ref.reach.orphan.title'), t('ref.reach.orphan.hint'), orphans);
      section(t('ref.reach.dependent.title'), t('ref.reach.dependent.hint'), dependents);
    }
    parts.push(
      el('h4', 'ref-h', `${t('ref.reach.unused.title')} (${r.unusedTypes.length})`),
      el('p', 'ref-hint', t('ref.reach.unused.hint')),
    );
    parts.push(
      r.unusedTypes.length === 0
        ? el('p', undefined, t('ref.review.none'))
        : unusedTable(r.unusedTypes),
    );
    if (r.truncated) parts.push(el('p', 'ref-hint', t('ref.review.more')));
    result.replaceChildren(...parts);
  };

  const run = (): void => {
    const names = input.value
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => s !== '');
    render(analyzeReachability(index, names));
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') run();
  });

  const form = el('div', 'ref-filter');
  form.append(
    createEl('label', { text: t('ref.reach.roots'), attrs: { for: 'ref-reach-roots' } }),
    input,
    list,
    textButton(t('ref.reach.analyze'), run, 'ref-reach-run'),
    textButton(
      t('ref.reach.useSuggested'),
      () => {
        input.value = suggested.join(' ');
        run();
      },
      'ref-reach-suggest',
    ),
  );
  root.append(
    el('p', 'ref-hint', t('ref.reach.hint')),
    form,
    el('p', 'ref-hint', t('ref.reach.suggested', { names: suggested.slice(0, 20).join(', ') })),
    result,
  );
  render(analyzeReachability(index, []));
  return { el: root, refresh: () => undefined };
}
