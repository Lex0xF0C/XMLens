import { buildDataTypeMap, summarizeFacets, type DataTypeMap } from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, type RefEnv, type RefView } from './env';

const LIST_LIMIT = 200;

/**
 * Data type map: named simple types as a tree under the built-in type they restrict (lists and
 * unions apart), with effective facets, use counts, example values for patterns, groups of types
 * with identical base and facets, and attributes and elements that use built-in types directly.
 */
export function createTypesView(env: RefEnv): RefView {
  const { t } = env;
  const root = el('div', 'ref-pane ref-types');
  root.id = 'ref-types';
  let map: DataTypeMap | undefined;

  const nodeItem = (key: string, depth: number): HTMLLIElement => {
    const m = map as DataTypeMap;
    const n = m.nodes.get(key);
    const li = createEl('li', { attrs: { 'data-key': key } });
    if (n === undefined) return li;
    const line = el('div', 'ref-type-line');
    line.append(linkButton(n.name, () => env.openDecl(key)));
    const facts: string[] = [];
    if (n.variety !== 'atomic') facts.push(`${t(`ref.types.variety.${n.variety}`)}: ${n.base}`);
    if (n.facets.length > 0) facts.push(summarizeFacets(n.facets));
    facts.push(t('ref.types.uses', { count: n.uses }));
    if (!n.documented) facts.push(t('ref.types.undocumented'));
    line.append(el('span', 'ref-counts', ` ${facts.join(' · ')}`));
    if (n.example !== undefined) {
      line.append(
        el(
          'span',
          'ref-type-example',
          ` ${t(n.exampleChecked ? 'ref.types.example' : 'ref.types.exampleUnchecked', { value: n.example })}`,
        ),
      );
    }
    li.append(line);
    if (n.childKeys.length > 0 && depth < 20) {
      const ul = createEl('ul', { className: 'ref-type-tree' });
      for (const k of n.childKeys) ul.appendChild(nodeItem(k, depth + 1));
      li.append(ul);
    }
    return li;
  };

  const render = (): void => {
    map ??= buildDataTypeMap(env.index);
    const m = map;
    const parts: Node[] = [el('p', 'ref-hint', t('ref.types.hint'))];
    parts.push(el('h4', 'ref-h', t('ref.types.tree', { count: m.nodes.size })));
    if (m.groups.length === 0) parts.push(el('p', undefined, t('ref.review.none')));
    for (const g of m.groups) {
      const details = createEl('details', {
        className: 'ref-lineage',
        attrs: { open: '', 'data-group': g.group },
      });
      const label =
        g.group === 'list' || g.group === 'union'
          ? t(`ref.types.variety.${g.group}`)
          : `xs:${g.group}`;
      details.append(createEl('summary', { text: `${label} (${g.keys.length})` }));
      const ul = createEl('ul', { className: 'ref-type-tree' });
      for (const k of g.keys.slice(0, LIST_LIMIT)) ul.appendChild(nodeItem(k, 0));
      details.append(ul);
      parts.push(details);
    }

    parts.push(
      el('h4', 'ref-h', `${t('ref.types.duplicates')} (${m.duplicates.length})`),
      el('p', 'ref-hint', t('ref.types.duplicates.hint')),
    );
    if (m.duplicates.length === 0) {
      parts.push(el('p', undefined, t('ref.review.none')));
    } else {
      const list = el('ul', 'ref-obs');
      for (const group of m.duplicates.slice(0, LIST_LIMIT)) {
        const li = createEl('li');
        group.forEach((k, i) => {
          if (i > 0) li.append(', ');
          li.append(linkButton(m.nodes.get(k)?.name ?? k, () => env.openDecl(k)));
        });
        list.appendChild(li);
      }
      parts.push(list);
    }

    const builtins = tableOf(
      [t('ref.types.col.builtin'), t('ref.types.col.attributes'), t('ref.types.col.elements')],
      t('ref.types.builtins'),
    );
    for (const b of m.builtinUses.slice(0, LIST_LIMIT)) {
      const list = (names: readonly string[]): string =>
        names.length === 0
          ? '—'
          : `${names.slice(0, 30).join(', ')}${names.length > 30 ? ` +${names.length - 30}` : ''}`;
      builtins.body.appendChild(
        row(`xs:${b.builtin}`, list(b.attributes.map((a) => `@${a}`)), list(b.elements)),
      );
    }
    parts.push(
      el('h4', 'ref-h', t('ref.types.builtins')),
      el('p', 'ref-hint', t('ref.types.builtins.hint')),
      m.builtinUses.length === 0 ? el('p', undefined, t('ref.review.none')) : builtins.table,
    );
    root.replaceChildren(...parts);
  };

  let rendered = false;
  return {
    el: root,
    refresh: () => {
      if (rendered) return;
      rendered = true;
      render();
    },
  };
}
