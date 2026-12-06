import {
  DEFAULT_REL_KINDS,
  REL_EDGE_KINDS,
  ancestorPaths,
  buildDeclGraph,
  buildNameGraph,
  hubRows,
  impactOf,
  neighborhood,
  relationMatrix,
  type RelEdgeKind,
  type RelGraph,
  type RelNode,
} from '@xmlens/core';
import { buildDiagramSvgDocument, layoutColumns, type DiagramBoxInput } from '@xmlens/viz';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

type GraphMode = 'decl' | 'name';
type ViewMode = 'around' | 'paths' | 'impact' | 'map';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LIST_LIMIT = 1500;
const HUB_LIMITS = [20, 40, 80] as const;
const MATRIX_MAX = 30;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
  className?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (className !== undefined) node.setAttribute('class', className);
  return node;
}

/**
 * Relationships between declarations: a clickable neighbourhood diagram (parents on the left,
 * children on the right), every path from the top of the schema, the declarations a change would
 * affect, and a hub map. Everything is also available as text and tables.
 */
export function createRelationsView(env: RefEnv): RefView & { select(id: string): void } {
  const { t, index } = env;
  const graphs: Record<GraphMode, RelGraph> = {
    decl: buildDeclGraph(index),
    name: buildNameGraph(index),
  };
  let graphMode: GraphMode = 'decl';
  let view: ViewMode = 'around';
  let depth = 1;
  let kinds = new Set<RelEdgeKind>(DEFAULT_REL_KINDS);
  let hubLimit: number = HUB_LIMITS[1];
  let selected: string | undefined;
  let lastSvg = '';

  const root = el('div', 'ref-split');
  const side = el('div', 'ref-side');
  const searchId = 'ref-rel-search';
  const search = createEl('input', { attrs: { id: searchId, type: 'text', autocomplete: 'off' } });
  const count = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const list = createEl('ul', {
    className: 'ref-list',
    attrs: { id: 'ref-rel-list', 'aria-label': t('rel.listLabel') },
  });
  side.append(
    createEl('label', { text: t('rel.search'), attrs: { for: searchId } }),
    search,
    count,
    list,
  );

  const main = el('div', 'ref-pane');
  const controls = el('div', 'ref-filter');
  const select = (
    id: string,
    label: string,
    options: readonly (readonly [string, string])[],
    onChange: (value: string) => void,
  ): { wrap: HTMLElement; input: HTMLSelectElement } => {
    const input = createEl('select', { className: 'tb-select', attrs: { id } });
    for (const [value, text] of options) {
      input.appendChild(createEl('option', { text, attrs: { value } }));
    }
    input.addEventListener('change', () => onChange(input.value));
    const wrap = el('span');
    wrap.append(
      createEl('label', { text: label, attrs: { for: id } }),
      document.createTextNode(' '),
      input,
    );
    return { wrap, input };
  };
  const graphSel = select(
    'ref-rel-graph',
    t('rel.graph.label'),
    [
      ['decl', t('rel.graph.decl')],
      ['name', t('rel.graph.name')],
    ],
    (v) => setGraph(v as GraphMode),
  );
  const viewSel = select(
    'ref-rel-view',
    t('rel.view.label'),
    [
      ['around', t('rel.view.around')],
      ['paths', t('rel.view.paths')],
      ['impact', t('rel.view.impact')],
      ['map', t('rel.view.map')],
    ],
    (v) => {
      view = v as ViewMode;
      render();
    },
  );
  const depthSel = select(
    'ref-rel-depth',
    t('rel.depth'),
    [
      ['1', '1'],
      ['2', '2'],
      ['3', '3'],
    ],
    (v) => {
      depth = Number.parseInt(v, 10);
      render();
    },
  );
  const kindBox = createEl('fieldset', { className: 'ref-kinds' });
  kindBox.appendChild(createEl('legend', { text: t('rel.kinds') }));
  for (const kind of REL_EDGE_KINDS) {
    const id = `ref-rel-kind-${kind}`;
    const box = createEl('input', { attrs: { type: 'checkbox', id } });
    box.checked = kinds.has(kind);
    box.addEventListener('change', () => {
      kinds = new Set(REL_EDGE_KINDS.filter((k) => (k === kind ? box.checked : kinds.has(k))));
      render();
    });
    const label = createEl('label', { className: 'ref-kind-opt' });
    label.append(box, document.createTextNode(` ${t(`rel.kind.${kind}`)}`));
    kindBox.appendChild(label);
  }
  controls.append(graphSel.wrap, viewSel.wrap, depthSel.wrap, kindBox);

  const note = el('p', 'ref-hint');
  const heading = el('h3', 'ref-card-title');
  const output = createEl('div', { attrs: { 'aria-live': 'polite' } });
  main.append(controls, note, heading, output);
  root.append(side, main);

  const kindLabel = (node: RelNode | undefined): string =>
    node === undefined ? '' : t(`ref.kind.${node.kind}`);
  const graph = (): RelGraph => graphs[effectiveGraph()];
  const effectiveGraph = (): GraphMode =>
    view === 'impact' || view === 'map' ? 'decl' : graphMode;

  /** Moves a selection between the two graphs when the view needs the other one. */
  const convert = (id: string | undefined, to: GraphMode): string | undefined => {
    if (id === undefined) return undefined;
    if (graphs[to].nodes.has(id)) return id;
    if (to === 'decl') return graphs.decl.nodes.has(`element:${id}`) ? `element:${id}` : undefined;
    const d = index.byKey.get(id);
    return d !== undefined && d.kind === 'element' && graphs.name.nodes.has(d.name)
      ? d.name
      : undefined;
  };

  const setGraph = (mode: GraphMode): void => {
    selected = convert(selected, mode) ?? firstNode(mode);
    graphMode = mode;
    graphSel.input.value = mode;
    renderList();
    render();
  };

  const firstNode = (mode: GraphMode): string | undefined => {
    const g = graphs[mode];
    const globals = [...g.nodes.values()].filter((n) => (g.byChild.get(n.id) ?? []).length === 0);
    return (globals.find((n) => n.kind === 'element') ?? globals[0] ?? [...g.nodes.values()][0])
      ?.id;
  };

  const sortedNodes = (g: RelGraph): RelNode[] =>
    [...g.nodes.values()].sort(
      (a, b) => a.label.localeCompare(b.label) || a.kind.localeCompare(b.kind),
    );

  const renderList = (): void => {
    const g = graphs[graphMode];
    const q = search.value.trim().toLowerCase();
    const items = sortedNodes(g).filter((n) => q === '' || n.label.toLowerCase().includes(q));
    count.textContent = t('rel.count', {
      shown: Math.min(items.length, LIST_LIMIT),
      total: items.length,
    });
    const frag = document.createDocumentFragment();
    for (const node of items.slice(0, LIST_LIMIT)) {
      const li = createEl('li');
      const b = createEl('button', {
        className: 'ref-list-item',
        attrs: {
          type: 'button',
          'data-id': node.id,
          'aria-current': node.id === selected ? 'true' : 'false',
        },
      });
      b.append(
        document.createTextNode(node.label),
        createEl('span', {
          className: 'ref-counts',
          text: graphMode === 'decl' ? ` ${kindLabel(node)}` : '',
        }),
      );
      b.addEventListener('click', () => choose(node.id));
      li.appendChild(b);
      frag.appendChild(li);
    }
    list.replaceChildren(frag);
  };

  const choose = (id: string, focusCenter = false): void => {
    selected = id;
    for (const b of list.querySelectorAll<HTMLElement>('[data-id]')) {
      b.setAttribute('aria-current', b.dataset['id'] === id ? 'true' : 'false');
    }
    render();
    list
      .querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
    if (focusCenter) output.querySelector<SVGElement>('.rel-center')?.focus();
  };

  const nodeLink = (id: string): HTMLElement => {
    const node = graph().nodes.get(id);
    const wrap = el('span');
    wrap.appendChild(linkButton(node?.label ?? id, () => choose(id)));
    if (node !== undefined && node.kind !== 'element' && node.kind !== 'elementName') {
      wrap.appendChild(el('span', 'ref-counts', ` (${kindLabel(node)})`));
    }
    return wrap;
  };

  const changedMark = (id: string): string => {
    const status = env.changed.status.get(id);
    return status === undefined ? '' : t(`ref.ver.${status}`);
  };

  // --- neighbourhood ---------------------------------------------------------------------------

  const renderAround = (center: string): void => {
    const g = graph();
    const nb = neighborhood(g, center, { kinds, depth });
    const levelNums = [...new Set(nb.levels.values())].sort((a, b) => a - b);
    const nodeOf = (id: string): RelNode | undefined => g.nodes.get(id);
    const columns: DiagramBoxInput[][] = levelNums.map((lvl) =>
      [...nb.levels]
        .filter(([, l]) => l === lvl)
        .map(([id]) => nodeOf(id))
        .filter((n): n is RelNode => n !== undefined)
        .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
        .map((n) => {
          const h = nb.hidden.get(n.id);
          const more = (h?.parents ?? 0) + (h?.children ?? 0);
          const mark = changedMark(n.id);
          const sub = [kindLabel(n), mark, more > 0 ? `+${more}` : ''].filter((s) => s !== '');
          return {
            id: n.id,
            label: n.label,
            sublabel: sub.join(' · '),
            kind: n.id === center ? 'center' : 'element',
            dashed: n.kind === 'group' || n.kind === 'attributeGroup',
          };
        }),
    );
    const layout = layoutColumns(
      columns,
      nb.edges.map((e) => ({
        from: e.parent,
        to: e.child,
        label: e.kind,
        dashed: e.kind !== 'child',
      })),
    );
    const title = t('rel.figure', { name: nodeOf(center)?.label ?? center });
    lastSvg = buildDiagramSvgDocument(layout, { title });

    const svg = svgEl(
      'svg',
      {
        viewBox: `0 0 ${Math.ceil(layout.width)} ${Math.ceil(layout.height)}`,
        width: String(Math.ceil(layout.width)),
        height: String(Math.ceil(layout.height)),
        role: 'group',
        'aria-label': title,
      },
      'rel-svg',
    );
    const defs = svgEl('defs', {});
    const marker = svgEl('marker', {
      id: 'rel-arrow',
      viewBox: '0 0 8 8',
      refX: '7',
      refY: '4',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto',
    });
    marker.appendChild(svgEl('path', { d: 'M0,0 L8,4 L0,8 z' }, 'rel-arrow'));
    defs.appendChild(marker);
    svg.appendChild(defs);
    for (const l of layout.links) {
      const mid = (l.x1 + l.x2) / 2;
      svg.appendChild(
        svgEl(
          'path',
          {
            d: `M${l.x1},${l.y1} C${mid},${l.y1} ${mid},${l.y2} ${l.x2},${l.y2}`,
            'marker-end': 'url(#rel-arrow)',
          },
          `rel-edge rel-edge-${l.label ?? 'child'}`,
        ),
      );
    }
    for (const b of layout.boxes) {
      const lvl = nb.levels.get(b.id) ?? 0;
      const changed = env.changed.status.has(b.id);
      const shown = b.label.length > 40 ? `${b.label.slice(0, 39)}…` : b.label;
      const g1 = svgEl(
        'g',
        {
          tabindex: '0',
          role: 'button',
          // The name starts with the visible text (WCAG 2.5.3); the kind and position follow.
          'aria-label': t('rel.node.aria', {
            name: [shown, ...(shown !== b.label ? [b.label] : []), b.sublabel ?? '']
              .filter((x) => x !== '')
              .join(', '),
            level: levelText(lvl),
          }),
        },
        `rel-node${b.id === center ? ' rel-center' : ''}${changed ? ' rel-changed' : ''}${b.dashed === true ? ' rel-dashed' : ''}`,
      );
      g1.appendChild(
        svgEl('rect', {
          x: String(b.x),
          y: String(b.y),
          width: String(b.width),
          height: String(b.height),
        }),
      );
      const text = svgEl(
        'text',
        { x: String(b.x + 8), y: String(b.y + (b.sublabel ? 15 : 22)) },
        'rel-label',
      );
      text.textContent = shown;
      g1.appendChild(text);
      const activate = (): void => choose(b.id, true);
      g1.addEventListener('click', activate);
      g1.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          activate();
        }
      });
      svg.appendChild(g1);
      if (b.sublabel) {
        // Outside the button: the kind is part of the button's name, so it is hidden from readers
        // here and not counted as the button's visible text.
        const sub = svgEl(
          'text',
          { x: String(b.x + 8), y: String(b.y + 29), 'aria-hidden': 'true' },
          'rel-sub',
        );
        sub.textContent = b.sublabel.length > 40 ? `${b.sublabel.slice(0, 39)}…` : b.sublabel;
        svg.appendChild(sub);
      }
    }
    const figure = el('div', 'rel-figure');
    figure.appendChild(svg);

    const actions = el('div', 'ref-actions');
    if (graphMode === 'decl' && index.byKey.has(center)) {
      actions.appendChild(textButton(t('ref.where.openCard'), () => env.openDecl(center)));
    }
    actions.appendChild(
      textButton(t('rel.exportSvg'), () =>
        env.download(lastSvg, 'schema-relations.svg', 'image/svg+xml'),
      ),
    );
    const parts: Node[] = [actions];
    const warn: string[] = [];
    if (nb.truncated) warn.push(t('rel.truncated'));
    if (nb.edges.length === 0) warn.push(t('rel.noNeighbors'));
    if (warn.length > 0) parts.push(el('p', 'ref-warn', warn.join(' ')));
    parts.push(figure);

    const { table, body } = tableOf(
      [t('rel.col.name'), t('rel.col.kind'), t('rel.col.position'), t('rel.col.more')],
      t('rel.table.label'),
    );
    const rows = [...nb.levels]
      .sort(
        (a, b) =>
          a[1] - b[1] || (nodeOf(a[0])?.label ?? '').localeCompare(nodeOf(b[0])?.label ?? ''),
      )
      .map(([id, lvl]) => {
        const h = nb.hidden.get(id);
        return row(
          nodeLink(id),
          [kindLabel(nodeOf(id)), changedMark(id)].filter((s) => s !== '').join(' · '),
          levelText(lvl),
          h === undefined ? '' : t('rel.hiddenText', { parents: h.parents, children: h.children }),
        );
      });
    body.append(...rows);
    const details = createEl('details', { className: 'ref-note' });
    details.open = true;
    details.append(createEl('summary', { text: t('rel.table.summary') }), table);
    parts.push(details);
    output.replaceChildren(...parts);
  };

  const levelText = (lvl: number): string =>
    lvl === 0
      ? t('rel.level.center')
      : lvl < 0
        ? t('rel.level.parent', { n: -lvl })
        : t('rel.level.child', { n: lvl });

  // --- paths -----------------------------------------------------------------------------------

  const renderPaths = (target: string): void => {
    const g = graph();
    const result = ancestorPaths(g, target, { kinds });
    heading.textContent = t('rel.paths.title', { count: result.paths.length });
    const parts: Node[] = [];
    if (result.truncated) parts.push(el('p', 'ref-warn', t('rel.paths.truncated')));
    const ol = el('ol', 'ref-paths rel-paths');
    for (const p of result.paths) {
      const li = el('li');
      p.nodes.forEach((id, i) => {
        if (i > 0) {
          const k = p.kinds[i - 1];
          li.appendChild(
            document.createTextNode(
              k === undefined || k === 'child' ? ' › ' : ` ›(${t(`rel.kind.${k}`)}) `,
            ),
          );
        }
        li.appendChild(
          i === p.nodes.length - 1
            ? el('strong', undefined, g.nodes.get(id)?.label ?? id)
            : nodeLink(id),
        );
      });
      ol.appendChild(li);
    }
    if (result.paths.length === 0) parts.push(el('p', undefined, t('rel.paths.none')));
    else {
      parts.push(el('p', 'ref-hint', t('rel.paths.hint')));
      parts.push(ol);
    }
    output.replaceChildren(...parts);
  };

  // --- impact ----------------------------------------------------------------------------------

  const renderImpact = (start: string): void => {
    const g = graph();
    const imp = impactOf(g, start, { kinds });
    heading.textContent = t('rel.impact.title', { count: imp.distances.size - 1 });
    const parts: Node[] = [el('p', 'ref-hint', t('rel.impact.hint'))];
    const actions = el('div', 'ref-actions');
    const changedKeys = [...env.changed.status]
      .filter(([k, s]) => s !== 'removed' && g.nodes.has(k))
      .map(([k]) => k);
    if (changedKeys.length > 0) {
      actions.appendChild(
        textButton(
          t('rel.impact.fromChanged', { count: changedKeys.length, name: env.changed.label }),
          () => renderChangedImpact(changedKeys),
        ),
      );
    } else {
      actions.appendChild(el('span', 'ref-hint', t('rel.impact.noChanged')));
    }
    parts.push(actions);
    if (imp.truncated) parts.push(el('p', 'ref-warn', t('rel.impact.truncated')));
    parts.push(
      impactTable(
        [...imp.distances].filter(([id]) => id !== start),
        t('rel.impact.none'),
      ),
    );
    output.replaceChildren(...parts);
  };

  const impactTable = (entries: readonly (readonly [string, number])[], empty: string): Node => {
    if (entries.length === 0) return el('p', undefined, empty);
    const g = graph();
    const { table, body } = tableOf(
      [t('rel.col.distance'), t('rel.col.name'), t('rel.col.kind'), t('rel.col.changed')],
      t('rel.impact.tableLabel'),
    );
    const sorted = [...entries].sort(
      (a, b) =>
        a[1] - b[1] ||
        (g.nodes.get(a[0])?.label ?? '').localeCompare(g.nodes.get(b[0])?.label ?? ''),
    );
    for (const [id, dist] of sorted.slice(0, 2000)) {
      body.appendChild(
        row(String(dist), nodeLink(id), kindLabel(g.nodes.get(id)), changedMark(id)),
      );
    }
    return table;
  };

  const renderChangedImpact = (keys: readonly string[]): void => {
    const g = graph();
    const union = new Map<string, number>();
    let truncated = false;
    for (const k of keys) {
      const imp = impactOf(g, k, { kinds, maxNodes: 2000 });
      truncated ||= imp.truncated;
      for (const [id, dist] of imp.distances) {
        const cur = union.get(id);
        if (cur === undefined || dist < cur) union.set(id, dist);
      }
    }
    const affected = [...union].filter(([id]) => !keys.includes(id));
    heading.textContent = t('rel.impact.changedTitle', {
      count: affected.length,
      changed: keys.length,
    });
    const parts: Node[] = [];
    if (truncated) parts.push(el('p', 'ref-warn', t('rel.impact.truncated')));
    parts.push(impactTable(affected, t('rel.impact.none')));
    output.replaceChildren(...parts);
  };

  // --- map -------------------------------------------------------------------------------------

  const renderMap = (): void => {
    const g = graph();
    const rows = hubRows(g, { kinds }).slice(0, hubLimit);
    heading.textContent = t('rel.map.title', { count: rows.length });
    const limitWrap = el('span');
    const limitId = 'ref-rel-hubs';
    const limit = createEl('select', { className: 'tb-select', attrs: { id: limitId } });
    for (const n of HUB_LIMITS) {
      limit.appendChild(createEl('option', { text: String(n), attrs: { value: String(n) } }));
    }
    limit.value = String(hubLimit);
    limit.addEventListener('change', () => {
      hubLimit = Number.parseInt(limit.value, 10);
      render();
    });
    limitWrap.append(
      createEl('label', { text: t('rel.map.limit'), attrs: { for: limitId } }),
      document.createTextNode(' '),
      limit,
    );
    const parts: Node[] = [el('p', 'ref-hint', t('rel.map.hint')), limitWrap];
    const { table, body } = tableOf(
      [
        t('rel.col.name'),
        t('rel.col.kind'),
        t('rel.map.directUsers'),
        t('rel.map.impact'),
        t('rel.map.directUsed'),
      ],
      t('rel.map.tableLabel'),
    );
    for (const r of rows) {
      body.appendChild(
        row(
          linkButton(r.label, () => {
            view = 'around';
            viewSel.input.value = 'around';
            choose(r.id);
          }),
          t(`ref.kind.${r.kind}`),
          String(r.directUsers),
          r.capped ? `${r.impact}+` : String(r.impact),
          String(r.directUsed),
        ),
      );
    }
    parts.push(table);
    const ids = rows.slice(0, MATRIX_MAX).map((r) => r.id);
    if (ids.length > 1) {
      const cells = relationMatrix(g, ids, ids, kinds);
      const mt = createEl('table', {
        className: 'ref-table rel-matrix',
        attrs: { 'aria-label': t('rel.map.matrixLabel') },
      });
      const thead = createEl('thead');
      const hr = createEl('tr');
      hr.appendChild(createEl('th', { text: t('rel.map.matrixCorner'), attrs: { scope: 'col' } }));
      for (const id of ids)
        hr.appendChild(
          createEl('th', {
            text: g.nodes.get(id)?.label ?? id,
            className: 'rel-matrix-col',
            attrs: { scope: 'col' },
          }),
        );
      thead.appendChild(hr);
      const tb = createEl('tbody');
      ids.forEach((id, r) => {
        const tr = createEl('tr');
        tr.appendChild(
          createEl('th', { text: g.nodes.get(id)?.label ?? id, attrs: { scope: 'row' } }),
        );
        ids.forEach((other, c) => {
          const ks = cells[r]?.[c] ?? [];
          const td = createEl('td', {
            text: ks.map((k) => t(`rel.kind.short.${k}`)).join(''),
            ...(ks.length > 0
              ? {
                  attrs: {
                    title: `${g.nodes.get(id)?.label ?? id} → ${g.nodes.get(other)?.label ?? other}: ${ks.map((k) => t(`rel.kind.${k}`)).join(', ')}`,
                  },
                }
              : {}),
          });
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      mt.append(thead, tb);
      const det = createEl('details', { className: 'ref-note' });
      det.append(
        createEl('summary', { text: t('rel.map.matrixSummary', { count: ids.length }) }),
        el('p', 'ref-hint', t('rel.map.matrixHint')),
        mt,
      );
      det.open = true;
      parts.push(det);
    }
    output.replaceChildren(...parts);
  };

  // --- shell -----------------------------------------------------------------------------------

  const render = (): void => {
    depthSel.wrap.hidden = view !== 'around';
    kindBox.hidden = false;
    const forced = effectiveGraph() !== graphMode;
    note.hidden = !forced;
    note.textContent = forced ? t('rel.forcedDecl') : '';
    const g = graph();
    if (view === 'map') {
      side.hidden = true;
      renderMap();
      return;
    }
    side.hidden = false;
    const sel = convert(selected, effectiveGraph());
    if (sel === undefined || !g.nodes.has(sel)) {
      heading.textContent = '';
      output.replaceChildren(el('p', undefined, t('rel.none')));
      return;
    }
    const node = g.nodes.get(sel);
    heading.textContent = t(`rel.heading.${view}`, {
      name: node?.label ?? sel,
      kind: kindLabel(node),
    });
    if (view === 'around') renderAround(sel);
    else if (view === 'paths') renderPaths(sel);
    else renderImpact(sel);
  };

  search.addEventListener('input', renderList);
  selected = firstNode('decl');
  renderList();
  render();

  return {
    el: root,
    refresh: render,
    select(id: string): void {
      if (index.byKey.has(id)) {
        graphMode = 'decl';
      } else if (index.elementNames.has(id)) {
        graphMode = 'name';
      } else {
        return;
      }
      graphSel.input.value = graphMode;
      if (view === 'map') {
        view = 'around';
        viewSel.input.value = 'around';
      }
      selected = id;
      renderList();
      render();
      list
        .querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    },
  };
}
