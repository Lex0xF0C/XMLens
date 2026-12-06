import { diffNames, formatNameDiff, groupNamesByWord } from '@xmlens/core';
import { createEl } from '../dom';
import { createReviewSection } from './reviewSection';
import { el, linkButton, row, tableOf, type RefEnv, type RefView } from './env';

const NAME_LIMIT = 40;

/** Attribute × element table, name vocabulary, and neutral observations for a reviewer. */
export function createVocabularyView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane');

  const nameLinks = (names: readonly string[], limit = NAME_LIMIT): DocumentFragment => {
    const f = document.createDocumentFragment();
    names.slice(0, limit).forEach((n, i) => {
      if (i > 0) f.append(', ');
      f.appendChild(linkButton(n, () => env.openName(n)));
    });
    if (names.length > limit) f.append(` … (+${names.length - limit})`);
    return f;
  };

  /** Text form of the character difference, for example `(h[C|c]ontainer)`. */
  const diffNote = (a: string, b: string): HTMLElement => {
    const code = createEl('code', {
      text: formatNameDiff(diffNames(a, b)),
      attrs: { title: t('ref.obs.diffHint') },
    });
    return code;
  };

  const section = (title: string, hint: string | undefined, ...content: Node[]): HTMLElement => {
    const s = el('section', 'ref-section');
    s.appendChild(el('h3', 'ref-h', title));
    if (hint !== undefined) s.appendChild(el('p', 'ref-hint', hint));
    s.append(...content);
    return s;
  };

  const attributeSection = (): HTMLElement => {
    const filterId = 'ref-vocab-attr-filter';
    const label = createEl('label', { text: t('ref.vocab.attrFilter'), attrs: { for: filterId } });
    const input = createEl('input', { attrs: { id: filterId, type: 'text', autocomplete: 'off' } });
    const { table, body } = tableOf(
      [t('ref.col.name'), t('ref.col.type'), t('ref.col.elementCount'), t('ref.col.elements')],
      t('ref.vocab.attributes'),
    );
    const rows = [...index.attributeNames.values()].sort(
      (a, b) => b.elements.length - a.elements.length || a.name.localeCompare(b.name),
    );
    const render = (): void => {
      const q = input.value.trim().toLowerCase();
      body.replaceChildren(
        ...rows
          .filter((r) => q === '' || r.name.toLowerCase().includes(q))
          .slice(0, 1500)
          .map((r) =>
            row(
              `@${r.name}`,
              r.typeLabels.join(', '),
              String(r.elements.length),
              nameLinks(r.elements),
            ),
          ),
      );
    };
    input.addEventListener('input', render);
    render();
    return section(t('ref.vocab.attributes'), t('ref.vocab.attributesHint'), label, input, table);
  };

  const wordSection = (): HTMLElement => {
    const groups = groupNamesByWord([...index.elementNames.keys()], 3).slice(0, 150);
    const { table, body } = tableOf(
      [t('ref.col.word'), t('ref.col.count'), t('ref.col.elements')],
      t('ref.vocab.words'),
    );
    for (const g of groups)
      body.appendChild(row(g.word, String(g.names.length), nameLinks(g.names)));
    return section(
      t('ref.vocab.words'),
      t('ref.vocab.wordsHint'),
      groups.length === 0 ? el('p', undefined, t('ref.vocab.none')) : table,
    );
  };

  const observationSection = (): HTMLElement => {
    const o = env.observations();
    const parts: Node[] = [];
    const block = (title: string, items: readonly Node[]): void => {
      if (items.length === 0) return;
      const ul = el('ul', 'ref-obs');
      for (const i of items.slice(0, 200)) {
        const li = el('li');
        li.appendChild(i);
        ul.appendChild(li);
      }
      parts.push(el('h4', 'ref-h', `${title} (${items.length})`), ul);
    };
    block(
      t('ref.obs.caseVariants'),
      o.caseVariants.map((g) => {
        const f = nameLinks(g);
        const a = g[0];
        const b = g[1];
        if (a !== undefined && b !== undefined) {
          f.append(' ', diffNote(a, b));
        }
        return f;
      }),
    );
    block(
      t('ref.obs.crossKind'),
      o.crossKindNames.map((c) => {
        const f = document.createDocumentFragment();
        c.keys.forEach((k, i) => {
          if (i > 0) f.append(' / ');
          f.appendChild(linkButton(env.describeKey(k), () => env.openDecl(k)));
        });
        return f;
      }),
    );
    block(
      t('ref.obs.similar'),
      o.similarNames.map(([a, b]) => {
        const f = document.createDocumentFragment();
        f.append(
          linkButton(a, () => env.openName(a)),
          ' ~ ',
          linkButton(b, () => env.openName(b)),
          ' ',
          diffNote(a, b),
        );
        return f;
      }),
    );
    block(
      t('ref.obs.typeVariants'),
      o.typeVariants.map((v) => {
        const f = document.createDocumentFragment();
        f.append(
          linkButton(v.name, () => env.openName(v.name)),
          `: ${v.types.join(', ')}`,
        );
        return f;
      }),
    );
    block(
      t('ref.obs.unreferenced'),
      o.unreferenced.map((k) => linkButton(env.describeKey(k), () => env.openDecl(k))),
    );
    parts.push(
      el(
        'p',
        undefined,
        t('ref.obs.undocumented', { count: o.undocumented.length, total: index.decls.length }),
      ),
    );
    return section(t('ref.obs.title'), t('ref.obs.hint'), ...parts);
  };

  const refresh = (): void => {
    root.replaceChildren(
      attributeSection(),
      wordSection(),
      observationSection(),
      createReviewSection(env),
    );
  };
  refresh();
  return { el: root, refresh };
}
