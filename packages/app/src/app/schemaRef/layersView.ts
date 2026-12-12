import { LAYER_ORDER, type LayerEntry, type LayerId, type LayerMap } from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const CHIP_LIMIT = 400;
const CYCLE_LIMIT = 100;

/**
 * Layer map: every element name placed in a band by what its content holds and where it sits
 * (root, recursive hierarchy, container, text block, inline text, value, marker). Selecting a name
 * marks its parents and children in the other bands, so the reader sees how the layers connect.
 * Bands of buttons are the diagram and its own text alternative; a matrix counts the
 * parent/child pairs between layers, and recursive groups are listed.
 */
export function createLayersView(
  env: RefEnv,
  layers: () => LayerMap,
): RefView & { select(name: string): void } {
  const { t } = env;
  const root = el('div', 'ref-pane ref-layers');
  root.id = 'ref-layers';
  let selected: string | undefined;
  let filter = '';
  let built = false;

  const filterId = 'ref-layers-filter';
  const filterInput = createEl('input', {
    attrs: { id: filterId, type: 'search', size: '24', 'aria-controls': 'ref-layers-bands' },
  });
  const bands = el('div', 'ref-layer-bands');
  bands.id = 'ref-layers-bands';
  const detail = el('div', 'ref-layer-detail');
  detail.id = 'ref-layers-detail';
  detail.setAttribute('aria-live', 'polite');
  const lower = el('div');

  const layerName = (l: LayerId): string => t(`ref.layer.${l}`);

  const renderDetail = (map: LayerMap): void => {
    const e = selected === undefined ? undefined : map.byName.get(selected);
    if (e === undefined) {
      detail.replaceChildren(el('p', 'ref-hint', t('ref.layer.selectHint')));
      return;
    }
    const facts = createEl('dl', { className: 'ref-facts' });
    const fact = (label: string, value: Node | string): void => {
      const dd = createEl('dd');
      dd.append(value);
      facts.append(createEl('dt', { text: label }), dd);
    };
    fact(t('ref.layer.col.layer'), layerName(e.layer));
    fact(t('ref.ov.col.content'), e.kinds.map((k) => t(`ref.layer.kind.${k}`)).join(', '));
    if (e.recursive) fact(t('ref.layer.recursive'), t('ref.yes'));
    const names = (list: readonly string[]): Node => {
      const span = el('span', 'ref-names');
      if (list.length === 0) span.append('—');
      for (const n of list.slice(0, 60)) {
        const target = map.byName.get(n);
        span.append(
          linkButton(target === undefined ? n : `${n} (${layerName(target.layer)})`, () =>
            select(n),
          ),
        );
      }
      if (list.length > 60) span.append(` +${list.length - 60}`);
      return span;
    };
    fact(t('ref.layer.parents'), names(e.parents));
    fact(t('ref.layer.children'), names(e.children));
    const actions = el('div', 'ref-actions');
    actions.append(
      textButton(t('ref.layer.openWhere'), () => env.openName(e.name)),
      textButton(t('ref.card.relations'), () => env.openRelations(e.name)),
    );
    detail.replaceChildren(
      createEl('h4', { className: 'ref-h', text: e.name }),
      ...(e.kinds.length > 1 ? [el('p', 'ref-warn', t('ref.layer.varies'))] : []),
      facts,
      actions,
    );
  };

  const renderBands = (map: LayerMap): void => {
    const current = selected === undefined ? undefined : map.byName.get(selected);
    const parents = new Set(current?.parents ?? []);
    const children = new Set(current?.children ?? []);
    const needle = filter.trim().toLowerCase();
    const parts: Node[] = [];
    for (const layer of LAYER_ORDER) {
      const all = map.entries.filter((e) => e.layer === layer);
      if (all.length === 0) continue;
      const shown = needle === '' ? all : all.filter((e) => e.name.toLowerCase().includes(needle));
      const band = createEl('section', {
        className: 'ref-layer-band',
        attrs: { 'aria-labelledby': `ref-layer-h-${layer}`, 'data-layer': layer },
      });
      const out = map.flows
        .filter((f) => f.from === layer)
        .map((f) => t('ref.layer.flow', { layer: layerName(f.to), count: f.count }))
        .join(', ');
      band.append(
        createEl('h5', {
          className: 'ref-layer-title',
          text: t('ref.layer.bandTitle', { layer: layerName(layer), count: all.length }),
          attrs: { id: `ref-layer-h-${layer}` },
        }),
        el('p', 'ref-hint', t(`ref.layer.${layer}.rule`)),
      );
      const chips = createEl('ul', { className: 'ref-layer-chips' });
      for (const e of shown.slice(0, CHIP_LIMIT)) chips.appendChild(chip(e, parents, children));
      band.appendChild(chips);
      if (shown.length > CHIP_LIMIT) {
        band.appendChild(
          el('p', 'ref-hint', t('ref.ov.more', { count: shown.length - CHIP_LIMIT })),
        );
      } else if (shown.length === 0) {
        band.appendChild(el('p', 'ref-hint', t('ref.layer.noMatch')));
      }
      if (out !== '')
        band.appendChild(el('p', 'ref-layer-out', t('ref.layer.contains', { list: out })));
      parts.push(band);
    }
    bands.replaceChildren(...parts);
  };

  const chip = (e: LayerEntry, parents: Set<string>, children: Set<string>): HTMLLIElement => {
    const li = createEl('li');
    const role =
      e.name === selected
        ? 'selected'
        : parents.has(e.name) && children.has(e.name)
          ? 'both'
          : parents.has(e.name)
            ? 'parent'
            : children.has(e.name)
              ? 'child'
              : '';
    const marks: string[] = [];
    const used = env.usage.current?.elements.get(e.name)?.count;
    const scanned = env.usage.current !== undefined;
    if (e.recursive) marks.push(t('ref.layer.recursiveMark'));
    if (scanned)
      marks.push(
        used === undefined ? t('ref.layer.notUsed') : t('ref.layer.usedTimes', { count: used }),
      );
    if (role !== '') marks.push(t(`ref.layer.role.${role}`));
    const label = marks.length === 0 ? e.name : `${e.name} (${marks.join(', ')})`;
    const b = createEl('button', {
      className: 'ref-layer-chip',
      text: `${e.name}${e.recursive ? ' ↻' : ''}${scanned ? ` ·${used ?? 0}` : ''}`,
      attrs: {
        ...(scanned && used === undefined ? { 'data-unused': 'true' } : {}),
        type: 'button',
        'data-name': e.name,
        'aria-label': label,
        'aria-pressed': e.name === selected ? 'true' : 'false',
        ...(role !== '' ? { 'data-role': role } : {}),
      },
    });
    b.addEventListener('click', () => select(e.name));
    li.appendChild(b);
    return li;
  };

  const renderLower = (map: LayerMap): void => {
    const present = LAYER_ORDER.filter((l) => (map.counts.get(l) ?? 0) > 0);
    const matrix = tableOf(
      [t('ref.layer.matrixCorner'), ...present.map(layerName)],
      t('ref.layer.matrix'),
    );
    matrix.table.classList.add('rel-matrix');
    for (const from of present) {
      const cells: string[] = present.map((to) => {
        const f = map.flows.find((x) => x.from === from && x.to === to);
        return f === undefined ? '' : String(f.count);
      });
      const tr = row(layerName(from), ...cells);
      const first = tr.firstElementChild;
      if (first !== null) {
        const th = createEl('th', { text: layerName(from), attrs: { scope: 'row' } });
        tr.replaceChild(th, first);
      }
      matrix.body.appendChild(tr);
    }
    const cycles = tableOf(
      [t('ref.layer.col.size'), t('ref.layer.col.members')],
      t('ref.layer.cycles'),
    );
    for (const g of map.cycles.slice(0, CYCLE_LIMIT)) {
      const names = el('span', 'ref-names');
      for (const n of g.slice(0, 40)) names.append(linkButton(n, () => select(n)));
      if (g.length > 40) names.append(` +${g.length - 40}`);
      cycles.body.appendChild(row(String(g.length), names));
    }
    lower.replaceChildren(
      createEl('h4', { className: 'ref-h', text: t('ref.layer.matrix') }),
      el('p', 'ref-hint', t('ref.layer.matrix.hint')),
      matrix.table,
      createEl('h4', {
        className: 'ref-h',
        text: `${t('ref.layer.cycles')} (${map.cycles.length})`,
      }),
      el('p', 'ref-hint', t('ref.layer.cycles.hint')),
      map.cycles.length === 0 ? el('p', undefined, t('ref.review.none')) : cycles.table,
      ...(map.truncated || map.cycles.length > CYCLE_LIMIT
        ? [el('p', 'ref-hint', t('ref.review.more'))]
        : []),
    );
  };

  const build = (): void => {
    if (built) return;
    built = true;
    const form = el('div', 'ref-filter');
    form.append(
      createEl('label', { text: t('ref.layer.filter'), attrs: { for: filterId } }),
      filterInput,
    );
    const split = el('div', 'ref-layer-split');
    split.append(bands, detail);
    root.replaceChildren(
      el('p', 'ref-hint', t('ref.layer.hint')),
      form,
      el('p', 'ref-hint', t('ref.layer.legend')),
      split,
      lower,
    );
    renderLower(layers());
  };

  const render = (): void => {
    build();
    const map = layers();
    renderBands(map);
    renderDetail(map);
  };

  function select(name: string): void {
    if (!layers().byName.has(name)) return;
    selected = name;
    if (filter !== '' && !name.toLowerCase().includes(filter.trim().toLowerCase())) {
      filter = '';
      filterInput.value = '';
    }
    render();
    bands
      .querySelector<HTMLElement>(`[data-name="${CSS.escape(name)}"]`)
      ?.focus({ preventScroll: false });
  }

  filterInput.addEventListener('input', () => {
    filter = filterInput.value;
    renderBands(layers());
  });

  return { el: root, refresh: render, select };
}
