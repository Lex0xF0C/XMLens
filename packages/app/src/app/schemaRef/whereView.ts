import { createEl } from '../dom';
import {
  ELEMENT_NAME_PREFIX,
  el,
  linkButton,
  noteEditor,
  textButton,
  type RefEnv,
  type RefView,
} from './env';

const LIST_LIMIT = 1500;
const MAX_PATHS = 5;
const MAX_DEPTH = 10;

/** Shortest example paths from a top-level element down to `target` over the parent graph. */
function examplePaths(env: RefEnv, target: string): string[][] {
  const names = env.index.elementNames;
  const roots = new Set(
    [...names.values()].filter((n) => n.parents.length === 0).map((n) => n.name),
  );
  const out: string[][] = [];
  const queue: string[][] = [[target]];
  let steps = 0;
  while (queue.length > 0 && out.length < MAX_PATHS && steps < 5_000) {
    steps += 1;
    const path = queue.shift() as string[];
    const head = path[0] as string;
    const parents = names.get(head)?.parents ?? [];
    if (parents.length === 0 || (roots.has(head) && path.length > 1)) {
      out.push(path);
      continue;
    }
    if (path.length >= MAX_DEPTH) continue;
    for (const p of parents) {
      if (!path.includes(p)) queue.push([p, ...path]);
    }
  }
  return out;
}

/** "Where can this element be written?": children, parents, attributes, and example paths. */
export function createWhereView(env: RefEnv): RefView & { select(name: string): void } {
  const { t, index } = env;
  const root = el('div', 'ref-split');
  const side = el('div', 'ref-side');
  const searchId = 'ref-where-search';
  const searchLabel = createEl('label', { text: t('ref.where.search'), attrs: { for: searchId } });
  const search = createEl('input', { attrs: { id: searchId, type: 'text', autocomplete: 'off' } });
  const count = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const list = createEl('ul', {
    className: 'ref-list',
    attrs: { id: 'ref-where-list', 'aria-label': t('ref.where.listLabel') },
  });
  side.append(searchLabel, search, count, list);
  const detail = createEl('div', {
    className: 'ref-card',
    attrs: { id: 'ref-where-detail', 'aria-live': 'polite' },
  });
  root.append(side, detail);

  const all = [...index.elementNames.keys()];
  let selected: string | undefined = all[0];

  const renderList = (): void => {
    const q = search.value.trim().toLowerCase();
    const items = all.filter((n) => q === '' || n.toLowerCase().includes(q));
    count.textContent = t('ref.where.count', {
      shown: Math.min(items.length, LIST_LIMIT),
      total: items.length,
    });
    const frag = document.createDocumentFragment();
    for (const name of items.slice(0, LIST_LIMIT)) {
      const info = index.elementNames.get(name);
      const li = createEl('li');
      const b = createEl('button', {
        className: 'ref-list-item',
        attrs: {
          type: 'button',
          'data-name': name,
          'aria-current': name === selected ? 'true' : 'false',
        },
      });
      b.append(
        document.createTextNode(name),
        createEl('span', {
          className: 'ref-counts',
          text: ` ${t('ref.where.counts', { children: info?.children.length ?? 0, parents: info?.parents.length ?? 0 })}`,
        }),
      );
      b.addEventListener('click', () => env.openName(name));
      li.appendChild(b);
      frag.appendChild(li);
    }
    list.replaceChildren(frag);
  };

  const nameList = (names: readonly string[], empty: string): HTMLElement => {
    if (names.length === 0) return el('p', undefined, empty);
    const ul = el('ul', 'ref-names');
    for (const n of names.slice(0, 500)) {
      const li = el('li');
      li.appendChild(linkButton(n, () => env.openName(n)));
      ul.appendChild(li);
    }
    return ul;
  };

  const renderDetail = (): void => {
    const info = selected === undefined ? undefined : index.elementNames.get(selected);
    if (info === undefined) {
      detail.replaceChildren(el('p', undefined, t('ref.where.none')));
      return;
    }
    const parts: Node[] = [];
    const head = el('div', 'ref-card-head');
    head.append(
      el('h3', 'ref-card-title', info.name),
      el('span', 'ref-kind', t('ref.kind.elementName')),
    );
    const globalKey = `element:${info.name}`;
    if (index.byKey.has(globalKey)) {
      head.appendChild(textButton(t('ref.where.openCard'), () => env.openDecl(globalKey)));
    }
    head.appendChild(textButton(t('ref.card.relations'), () => env.openRelations(info.name)));
    parts.push(head);
    if (info.typeLabels.length > 1) {
      parts.push(
        el('p', 'ref-warn', t('ref.where.typeVariants', { types: info.typeLabels.join(', ') })),
      );
    } else if (info.typeLabels[0] !== undefined) {
      parts.push(el('p', undefined, t('ref.where.type', { type: info.typeLabels[0] })));
    }
    const section = (title: string, node: Node): HTMLElement => {
      const s = el('section', 'ref-section');
      s.append(el('h4', 'ref-h', title), node);
      return s;
    };
    parts.push(
      section(
        t('ref.where.children', { count: info.children.length }),
        nameList(info.children, t('ref.where.noChildren')),
      ),
    );
    parts.push(
      section(
        t('ref.where.parents', { count: info.parents.length }),
        nameList(info.parents, t('ref.where.noParents')),
      ),
    );
    parts.push(
      section(
        t('ref.where.attributes', { count: info.attributes.length }),
        info.attributes.length === 0
          ? el('p', undefined, t('ref.where.noAttributes'))
          : el('p', 'ref-inline-list', info.attributes.map((a) => `@${a}`).join('  ')),
      ),
    );
    const paths = examplePaths(env, info.name);
    const ul = el('ul', 'ref-paths');
    for (const p of paths) ul.appendChild(el('li', undefined, `/${p.join('/')}`));
    parts.push(
      section(
        t('ref.where.paths'),
        paths.length === 0 ? el('p', undefined, t('ref.where.noPaths')) : ul,
      ),
    );
    parts.push(noteEditor(env, `${ELEMENT_NAME_PREFIX}${info.name}`, () => refresh()));
    detail.replaceChildren(...parts);
  };

  const refresh = (): void => {
    renderList();
    renderDetail();
  };

  const select = (name: string): void => {
    if (!index.elementNames.has(name)) return;
    selected = name;
    refresh();
    list
      .querySelector<HTMLElement>(`[data-name="${CSS.escape(name)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  };
  search.addEventListener('input', renderList);
  refresh();
  return { el: root, refresh, select };
}
