import {
  formatCardinality,
  summarizeFacets,
  type XsdAttributeUse,
  type XsdChildRef,
  type XsdDecl,
  type XsdDeclKind,
} from '@xmlens/core';
import { createEl } from '../dom';
import {
  ELEMENT_NAME_PREFIX,
  declLink,
  el,
  firstLine,
  linkButton,
  noteEditor,
  row,
  tableOf,
  textButton,
  type RefEnv,
  type RefView,
} from './env';

const KIND_ORDER: readonly XsdDeclKind[] = [
  'element',
  'complexType',
  'simpleType',
  'group',
  'attributeGroup',
  'attribute',
];
const LIST_LIMIT = 1500;

/** Reference cards: one per global declaration, in the style of a generated specification. */
export function createCardView(env: RefEnv): RefView & { select(key: string): void } {
  const { t, index } = env;
  const root = el('div', 'ref-split');
  const side = el('div', 'ref-side');
  const filterRow = el('div', 'ref-filter');
  const kindId = 'ref-card-kind';
  const kindLabel = createEl('label', { text: t('ref.card.kind'), attrs: { for: kindId } });
  const kindSelect = createEl('select', { className: 'tb-select', attrs: { id: kindId } });
  kindSelect.appendChild(createEl('option', { text: t('ref.card.kindAll'), attrs: { value: '' } }));
  for (const k of KIND_ORDER) {
    const n = index.decls.filter((d) => d.kind === k).length;
    if (n > 0) {
      kindSelect.appendChild(
        createEl('option', { text: `${t(`ref.kind.${k}`)} (${n})`, attrs: { value: k } }),
      );
    }
  }
  const searchId = 'ref-card-search';
  const searchLabel = createEl('label', { text: t('ref.card.search'), attrs: { for: searchId } });
  const search = createEl('input', { attrs: { id: searchId, type: 'text', autocomplete: 'off' } });
  const undocId = 'ref-card-undoc';
  const undocWrap = el('div', 'diff-check');
  const undoc = createEl('input', { attrs: { id: undocId, type: 'checkbox' } });
  undocWrap.append(
    undoc,
    createEl('label', { text: t('ref.card.undocumented'), attrs: { for: undocId } }),
  );
  filterRow.append(kindLabel, kindSelect, searchLabel, search, undocWrap);
  const count = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const list = createEl('ul', {
    className: 'ref-list',
    attrs: { id: 'ref-card-list', 'aria-label': t('ref.card.listLabel') },
  });
  side.append(filterRow, count, list);
  const card = createEl('article', {
    className: 'ref-card',
    attrs: { id: 'ref-card', 'aria-live': 'polite' },
  });
  root.append(side, card);

  let selected: string | undefined = index.decls[0]?.key;

  const matches = (d: XsdDecl): boolean => {
    if (kindSelect.value !== '' && d.kind !== kindSelect.value) return false;
    if (undoc.checked && d.documentation !== undefined) return false;
    const q = search.value.trim().toLowerCase();
    return (
      q === '' ||
      d.name.toLowerCase().includes(q) ||
      (d.documentation ?? '').toLowerCase().includes(q)
    );
  };

  const renderList = (): void => {
    const items = index.decls
      .filter(matches)
      .sort(
        (a, b) =>
          KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name),
      );
    count.textContent = t('ref.card.count', {
      shown: Math.min(items.length, LIST_LIMIT),
      total: items.length,
    });
    const frag = document.createDocumentFragment();
    for (const d of items.slice(0, LIST_LIMIT)) {
      const li = createEl('li');
      const note = env.notes.get(d.key);
      const b = createEl('button', {
        className: 'ref-list-item',
        attrs: {
          type: 'button',
          'data-key': d.key,
          'aria-current': d.key === selected ? 'true' : 'false',
        },
      });
      b.append(
        createEl('span', { className: 'ref-kind', text: t(`ref.kind.${d.kind}`) }),
        document.createTextNode(` ${d.name}`),
      );
      if (note !== undefined) {
        b.appendChild(
          createEl('span', { className: 'ref-mark', text: ` [${t(`ref.mark.${note.mark}`)}]` }),
        );
      }
      b.addEventListener('click', () => env.openDecl(d.key));
      li.appendChild(b);
      frag.appendChild(li);
    }
    list.replaceChildren(frag);
  };

  const attributeTable = (attrs: readonly XsdAttributeUse[]): HTMLElement => {
    const { table, body } = tableOf(
      [
        t('ref.col.name'),
        t('ref.col.type'),
        t('ref.col.use'),
        t('ref.col.constraints'),
        t('ref.col.origin'),
        t('ref.col.description'),
      ],
      t('ref.card.attributes'),
    );
    for (const a of attrs) {
      const parts: string[] = [];
      if (a.facets !== undefined && a.facets.length > 0) parts.push(summarizeFacets(a.facets));
      if (a.defaultValue !== undefined) parts.push(`default: ${a.defaultValue}`);
      if (a.fixedValue !== undefined) parts.push(`fixed: ${a.fixedValue}`);
      const origin: Node =
        a.origin.kind === 'own'
          ? document.createTextNode(t('ref.origin.own'))
          : declLink(
              env,
              a.origin.from,
              `${t(a.origin.kind === 'base' ? 'ref.origin.base' : 'ref.origin.group')}: ${env.describeKey(a.origin.from)}`,
            );
      body.appendChild(
        row(
          a.wildcard ? '@*' : `@${a.name}`,
          a.typeKey !== undefined
            ? declLink(env, a.typeKey, a.typeLabel ?? '')
            : (a.typeLabel ?? ''),
          a.wildcard ? '' : a.required ? t('ref.required') : t('ref.optional'),
          parts.join('; '),
          origin,
          firstLine(a.documentation),
        ),
      );
    }
    return table;
  };

  const childTable = (children: readonly XsdChildRef[]): HTMLElement => {
    const { table, body } = tableOf(
      [t('ref.col.name'), t('ref.col.occurrence'), t('ref.col.type')],
      t('ref.card.children'),
    );
    for (const c of children) {
      const nameCell = env.index.elementNames.has(c.name)
        ? linkButton(c.name, () =>
            env.index.byKey.has(`element:${c.name}`)
              ? env.openDecl(`element:${c.name}`)
              : env.openName(c.name),
          )
        : document.createTextNode(c.name);
      body.appendChild(
        row(nameCell, formatCardinality({ minOccurs: c.min, maxOccurs: c.max }), c.typeLabel ?? ''),
      );
    }
    return table;
  };

  const section = (title: string, ...content: Node[]): HTMLElement => {
    const s = el('section', 'ref-section');
    s.appendChild(el('h4', 'ref-h', title));
    s.append(...content);
    return s;
  };

  const facts = (pairs: readonly (readonly [string, string | Node | undefined])[]): HTMLElement => {
    const dl = el('dl', 'ref-facts');
    for (const [k, v] of pairs) {
      if (v === undefined || v === '') continue;
      dl.appendChild(el('dt', undefined, k));
      const dd = el('dd');
      dd.append(v);
      dl.appendChild(dd);
    }
    return dl;
  };

  const renderCard = (): void => {
    const d = selected === undefined ? undefined : index.byKey.get(selected);
    if (d === undefined) {
      card.replaceChildren(el('p', undefined, t('ref.card.none')));
      return;
    }
    const parts: Node[] = [];
    const head = el('div', 'ref-card-head');
    head.append(
      el('h3', 'ref-card-title', d.name),
      el('span', 'ref-kind', t(`ref.kind.${d.kind}`)),
    );
    const jump = textButton(t('ref.goto'), () => env.jumpTo(d), 'ref-goto');
    jump.disabled = d.offset === undefined;
    head.appendChild(jump);
    head.appendChild(textButton(t('ref.card.relations'), () => env.openRelations(d.key)));
    if (d.kind === 'element' || d.kind === 'complexType') {
      head.appendChild(textButton(t('ref.card.play'), () => env.openPlay(d.key)));
    }
    if (d.kind !== 'attribute') {
      head.appendChild(textButton(t('ref.card.compare'), () => env.openCompare(d.key)));
    }
    parts.push(head);
    parts.push(el('p', 'ref-doc', d.documentation ?? t('ref.noDescription')));
    parts.push(
      facts([
        [
          t('ref.fact.source'),
          d.line !== undefined ? t('ref.fact.line', { line: d.line }) : t('ref.fact.otherFile'),
        ],
        [
          t('ref.fact.type'),
          d.typeLabel === undefined ? undefined : declLink(env, d.typeKey, d.typeLabel),
        ],
        [
          t('ref.fact.substitution'),
          d.substitutionGroup === undefined
            ? undefined
            : declLink(
                env,
                `element:${d.substitutionGroup.replace(/^.*:/, '')}`,
                d.substitutionGroup,
              ),
        ],
        [
          t('ref.fact.derivation'),
          d.content?.base === undefined
            ? undefined
            : (() => {
                const f = document.createDocumentFragment();
                f.append(
                  `${t(`ref.derivation.${d.content.base.derivation}`)}: `,
                  declLink(env, d.content.base.key, d.content.base.label),
                );
                return f;
              })(),
        ],
        [t('ref.fact.abstract'), d.abstract ? t('ref.yes') : undefined],
        [t('ref.fact.nillable'), d.nillable ? t('ref.yes') : undefined],
        [t('ref.fact.mixed'), d.content?.mixed === true ? t('ref.yes') : undefined],
        [t('ref.fact.default'), d.defaultValue],
        [t('ref.fact.fixed'), d.fixedValue],
        [
          t('ref.fact.simple'),
          d.simple === undefined
            ? undefined
            : `${t(`ref.variety.${d.simple.variety}`)}${d.simple.base === '' ? '' : `: ${d.simple.base}`}`,
        ],
      ]),
    );
    if (d.simple !== undefined && d.simple.facets.length > 0) {
      const ul = el('ul', 'ref-facets');
      for (const f of d.simple.facets) ul.appendChild(el('li', undefined, `${f.name}: ${f.value}`));
      parts.push(section(t('ref.card.facets'), ul));
    }
    if (d.modelText !== undefined) {
      parts.push(
        section(
          t('ref.card.model'),
          el('code', 'ref-model', d.modelText),
          el('p', 'ref-hint', t('ref.card.modelHint')),
        ),
      );
    } else if (d.kind === 'complexType' || d.kind === 'group') {
      parts.push(section(t('ref.card.model'), el('p', undefined, t('ref.card.noModel'))));
    }
    if (d.children.length > 0 || d.hasWildcardChild) {
      const extra = d.hasWildcardChild ? [el('p', 'ref-hint', t('ref.card.wildcardChild'))] : [];
      parts.push(
        section(
          t('ref.card.children'),
          ...(d.children.length > 0 ? [childTable(d.children)] : []),
          ...extra,
        ),
      );
    }
    if (d.attributes.length > 0) {
      parts.push(section(t('ref.card.attributes'), attributeTable(d.attributes)));
    }
    if (d.usedBy.length > 0) {
      const ul = el('ul', 'ref-usedby');
      for (const u of d.usedBy.slice(0, 300)) {
        const li = el('li');
        li.append(
          `${t(`ref.role.${u.role}`)}: `,
          declLink(env, u.fromKey, env.describeKey(u.fromKey)),
          u.via === undefined ? '' : ` › ${u.via}`,
        );
        ul.appendChild(li);
      }
      parts.push(section(t('ref.card.usedBy', { count: d.usedBy.length }), ul));
    } else if (d.kind !== 'element') {
      parts.push(
        section(t('ref.card.usedBy', { count: 0 }), el('p', undefined, t('ref.card.notUsed'))),
      );
    }
    if (d.derived.length > 0) {
      const ul = el('ul', 'ref-usedby');
      for (const k of d.derived) {
        const li = el('li');
        li.appendChild(declLink(env, k, env.describeKey(k)));
        ul.appendChild(li);
      }
      parts.push(
        section(
          t(d.kind === 'element' ? 'ref.card.members' : 'ref.card.derived', {
            count: d.derived.length,
          }),
          ul,
        ),
      );
    }
    if (d.kind === 'element') {
      parts.push(
        section(
          t('ref.card.elsewhere'),
          linkButton(t('ref.card.openWhere', { name: d.name }), () => env.openName(d.name)),
        ),
      );
    }
    parts.push(noteEditor(env, d.key, () => refresh()));
    card.replaceChildren(...parts);
  };

  const refresh = (): void => {
    renderList();
    renderCard();
  };

  const select = (key: string): void => {
    if (key.startsWith(ELEMENT_NAME_PREFIX) || !index.byKey.has(key)) return;
    selected = key;
    refresh();
    list
      .querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  };

  for (const ctl of [kindSelect, search, undoc]) {
    ctl.addEventListener('input', renderList);
    ctl.addEventListener('change', renderList);
  }
  refresh();
  return { el: root, refresh, select };
}
