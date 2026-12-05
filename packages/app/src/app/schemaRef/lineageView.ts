import type { XsdDecl } from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, type RefEnv, type RefView } from './env';

const MAX_DEPTH = 12;

/** Type and group lineage: who derives from whom, and which types share which groups. */
export function createLineageView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane');

  const tree = (kind: 'complexType' | 'simpleType'): HTMLElement => {
    const decls = index.decls.filter((d) => d.kind === kind);
    const parentOf = (d: XsdDecl): string | undefined => {
      if (kind === 'complexType') return d.content?.base?.key;
      return decls.find((p) => p.derived.includes(d.key))?.key;
    };
    const roots = decls.filter((d) => {
      const p = parentOf(d);
      return p === undefined || !index.byKey.has(p);
    });
    const build = (d: XsdDecl, depth: number, seen: readonly string[]): HTMLElement => {
      const li = createEl('li');
      const kids = d.derived
        .map((k) => index.byKey.get(k))
        .filter((k): k is XsdDecl => k !== undefined && k.kind === kind && !seen.includes(k.key));
      const label = el('span', 'ref-lineage-label');
      label.appendChild(linkButton(d.name, () => env.openDecl(d.key)));
      if (d.content?.base !== undefined && kind === 'complexType') {
        label.append(` (${t(`ref.derivation.${d.content.base.derivation}`)})`);
      }
      li.appendChild(label);
      if (kids.length === 0 || depth >= MAX_DEPTH) {
        return li;
      }
      const details = createEl('details', { className: 'ref-lineage-more' });
      details.open = depth < 1;
      details.appendChild(
        createEl('summary', { text: t('ref.lineage.derivedCount', { count: kids.length }) }),
      );
      const ul = el('ul', 'ref-lineage');
      for (const k of kids) ul.appendChild(build(k, depth + 1, [...seen, d.key]));
      details.appendChild(ul);
      li.appendChild(details);
      return li;
    };
    const ul = el('ul', 'ref-lineage');
    for (const r of roots.sort(
      (a, b) => b.derived.length - a.derived.length || a.name.localeCompare(b.name),
    )) {
      ul.appendChild(build(r, 0, []));
    }
    return ul;
  };

  const groupTable = (kind: 'group' | 'attributeGroup'): HTMLElement => {
    const { table, body } = tableOf(
      [t('ref.col.name'), t('ref.col.usedByCount'), t('ref.col.usedBy')],
      t(`ref.lineage.${kind}`),
    );
    const groups = index.decls
      .filter((d) => d.kind === kind)
      .sort((a, b) => b.usedBy.length - a.usedBy.length || a.name.localeCompare(b.name));
    for (const g of groups) {
      const users = document.createDocumentFragment();
      const seen = new Set<string>();
      for (const u of g.usedBy) {
        if (seen.has(u.fromKey)) continue;
        seen.add(u.fromKey);
        if (seen.size > 12) {
          users.append(' …');
          break;
        }
        if (seen.size > 1) users.append(', ');
        users.appendChild(
          linkButton(index.byKey.get(u.fromKey)?.name ?? u.fromKey, () => env.openDecl(u.fromKey)),
        );
      }
      body.appendChild(
        row(
          linkButton(g.name, () => env.openDecl(g.key)),
          String(seen.size),
          users,
        ),
      );
    }
    return table;
  };

  const section = (title: string, hint: string, ...content: Node[]): HTMLElement => {
    const s = el('section', 'ref-section');
    s.append(el('h3', 'ref-h', title), el('p', 'ref-hint', hint), ...content);
    return s;
  };

  const refresh = (): void => {
    const has = (k: string): boolean => index.decls.some((d) => d.kind === k);
    const parts: Node[] = [];
    if (has('complexType')) {
      parts.push(
        section(
          t('ref.lineage.complexType'),
          t('ref.lineage.complexTypeHint'),
          tree('complexType'),
        ),
      );
    }
    if (has('simpleType')) {
      parts.push(
        section(t('ref.lineage.simpleType'), t('ref.lineage.simpleTypeHint'), tree('simpleType')),
      );
    }
    if (has('group'))
      parts.push(section(t('ref.lineage.group'), t('ref.lineage.groupHint'), groupTable('group')));
    if (has('attributeGroup')) {
      parts.push(
        section(
          t('ref.lineage.attributeGroup'),
          t('ref.lineage.groupHint'),
          groupTable('attributeGroup'),
        ),
      );
    }
    root.replaceChildren(
      ...(parts.length > 0 ? parts : [el('p', undefined, t('ref.lineage.none'))]),
    );
  };
  refresh();
  return { el: root, refresh };
}
