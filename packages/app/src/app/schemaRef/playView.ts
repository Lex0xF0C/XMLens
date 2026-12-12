import {
  buildContentAutomaton,
  checkSequence,
  serializeComposed,
  suggestRootElements,
  type AllowedChild,
  type ChildTarget,
  type ContentAutomaton,
  type ModelState,
  type XsdContent,
  type XsdModelNode,
} from '@xmlens/core';
import { layoutRailroad, type RailNode } from '@xmlens/viz';
import { createEl } from '../dom';
import { el, textButton, type RefEnv, type RefView } from './env';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_CHILDREN = 500;

interface Composed {
  name: string;
  target?: ChildTarget;
  children: Composed[];
}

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

const boundsLabel = (min: string, max: string): string =>
  `${min}..${max === 'unbounded' ? '∞' : max}`;

/** Railroad nodes for a content model; box ids map back to element names. */
function toRail(node: XsdModelNode, names: Map<string, string>, path: string): RailNode {
  let inner: RailNode;
  switch (node.kind) {
    case 'element':
      names.set(path, node.name);
      inner = { kind: 'box', id: path, label: node.name, style: 'element' };
      break;
    case 'group':
      inner = { kind: 'box', id: path, label: `‹${node.name}›`, style: 'group' };
      break;
    case 'any':
      names.set(path, '*');
      inner = { kind: 'box', id: path, label: 'any', style: 'any' };
      break;
    default:
      inner =
        node.kind === 'choice'
          ? { kind: 'choice', items: node.items.map((n, i) => toRail(n, names, `${path}.${i}`)) }
          : {
              kind: 'seq',
              items: node.items.map((n, i) => toRail(n, names, `${path}.${i}`)),
            };
  }
  const optional = node.min === '0';
  const loop = node.max === 'unbounded' || Number.parseInt(node.max, 10) > 1;
  if (!optional && !loop) return inner;
  return {
    kind: 'repeat',
    item: inner,
    optional,
    loop,
    label: loop ? boundsLabel(node.min, node.max) : '',
  };
}

/**
 * Content model playground: pick an element or type, see its content model as a railroad diagram,
 * and compose children one at a time from what may come next. Names that cannot come next are
 * explained when a typed sequence is checked. Descend into a written child to continue inside it;
 * the composed tree can be shown or opened as XML (placeholder values, not validated here).
 */
export function createPlayView(env: RefEnv): RefView & { select(key: string): void } {
  const { t, index } = env;
  const root = el('div', 'ref-pane ref-play');
  root.id = 'ref-play';

  const autoByKey = new Map<string, ContentAutomaton>();
  const autoByContent = new WeakMap<XsdContent, ContentAutomaton>();
  const automatonFor = (target: ChildTarget): ContentAutomaton => {
    if (target.kind === 'local' && target.content !== undefined) {
      let a = autoByContent.get(target.content);
      if (a === undefined) {
        a = buildContentAutomaton(index, target);
        autoByContent.set(target.content, a);
      }
      return a;
    }
    const id =
      target.kind === 'decl'
        ? `decl:${target.key}`
        : `local:${target.ownerKey}:${target.name}:${target.typeKey ?? target.typeLabel ?? ''}`;
    let a = autoByKey.get(id);
    if (a === undefined) {
      a = buildContentAutomaton(index, target);
      autoByKey.set(id, a);
    }
    return a;
  };

  const candidates = index.decls.filter((d) => d.kind === 'element' || d.kind === 'complexType');
  const pickId = 'ref-play-pick';
  const pick = createEl('select', { className: 'tb-select', attrs: { id: pickId } });
  for (const d of candidates) {
    pick.appendChild(
      createEl('option', {
        text: `${d.name} (${t(`ref.kind.${d.kind}`)})`,
        attrs: { value: d.key },
      }),
    );
  }
  const crumbs = createEl('nav', {
    className: 'ref-play-crumbs',
    attrs: { 'aria-label': t('ref.play.path') },
  });
  const body = el('div', 'ref-play-body');
  const xmlOut = createEl('pre', { className: 'ref-sample', attrs: { id: 'ref-play-xml' } });
  xmlOut.hidden = true;
  const live = el('p', 'ref-hint');
  live.setAttribute('aria-live', 'polite');
  live.id = 'ref-play-status';

  let tree: Composed | undefined;
  let path: Composed[] = [];

  const current = (): Composed | undefined => path[path.length - 1];

  const stateOf = (node: Composed, auto: ContentAutomaton): ModelState | undefined => {
    let s: ModelState | undefined = auto.start;
    for (const c of node.children) {
      if (s === undefined) return undefined;
      s = auto.step(s, c.name === '*' ? '*' : c.name);
    }
    return s;
  };

  const allowedLabel = (a: AllowedChild): string =>
    a.wildcard !== undefined
      ? t('ref.play.any', {
          namespace: a.wildcard.namespace,
          process: a.wildcard.processContents,
        })
      : a.name;

  const renderCrumbs = (): void => {
    const parts: Node[] = [];
    path.forEach((n, i) => {
      if (i > 0) parts.push(document.createTextNode(' › '));
      if (i === path.length - 1) {
        parts.push(createEl('strong', { text: n.name, attrs: { 'aria-current': 'location' } }));
      } else {
        parts.push(
          textButton(n.name, () => {
            path = path.slice(0, i + 1);
            render();
          }),
        );
      }
    });
    crumbs.replaceChildren(...parts);
  };

  const railroad = (auto: ContentAutomaton, target: ChildTarget, next: Set<string>): Node => {
    const content =
      target.kind === 'decl'
        ? (index.byKey.get(target.key)?.content ??
          index.byKey.get(index.byKey.get(target.key)?.typeKey ?? '')?.content)
        : (target.content ?? index.byKey.get(target.typeKey ?? '')?.content);
    // Draw the declaration's own model; extensions show their base as a leading group-like box.
    const model = content?.model;
    const base = content?.base;
    const names = new Map<string, string>();
    const items: RailNode[] = [];
    if (base !== undefined && !base.simple && base.derivation === 'extension') {
      items.push({ kind: 'box', id: 'base', label: `${base.label} …`, style: 'group' });
    }
    if (model !== undefined) items.push(toRail(model, names, 'm'));
    if (items.length === 0) return document.createTextNode('');
    const layout = layoutRailroad(
      items.length === 1 ? (items[0] as RailNode) : { kind: 'seq', items },
    );
    const svg = svgEl(
      'svg',
      {
        viewBox: `0 0 ${layout.width} ${layout.height}`,
        width: String(layout.width),
        height: String(layout.height),
        role: 'img',
        'aria-label': t('ref.play.diagram', { model: auto.modelText }),
      },
      'rr-svg',
    );
    for (const d of layout.paths) svg.appendChild(svgEl('path', { d }, 'rr-rail'));
    for (const b of layout.boxes) {
      const name = names.get(b.id);
      const isNext = name !== undefined && next.has(name);
      const g = svgEl('g', {}, `rr-box rr-${b.style}${isNext ? ' rr-next' : ''}`);
      g.appendChild(
        svgEl('rect', {
          x: String(b.x),
          y: String(b.y),
          width: String(b.w),
          height: String(b.h),
          rx: b.style === 'element' ? '0' : '2',
        }),
      );
      const text = svgEl('text', { x: String(b.x + b.w / 2), y: String(b.y + b.h / 2 + 4) });
      text.textContent = b.label;
      g.appendChild(text);
      svg.appendChild(g);
    }
    for (const l of layout.labels) {
      const text = svgEl('text', { x: String(l.x), y: String(l.y) }, 'rr-label');
      text.textContent = l.text;
      svg.appendChild(text);
    }
    const fig = createEl('figure', { className: 'rr-figure' });
    fig.appendChild(svg);
    if (layout.truncated) fig.appendChild(el('figcaption', 'ref-hint', t('ref.review.more')));
    return fig;
  };

  const renderXml = (): void => {
    if (tree === undefined || xmlOut.hidden) return;
    xmlOut.textContent = serializeComposed(index, tree);
  };

  const render = (): void => {
    renderCrumbs();
    const node = current();
    if (node === undefined || node.target === undefined) {
      body.replaceChildren(el('p', 'ref-hint', t('ref.play.pickHint')));
      return;
    }
    const auto = automatonFor(node.target);
    const parts: Node[] = [];
    parts.push(createEl('h4', { className: 'ref-h', text: node.name }));
    if (auto.anyContent) {
      parts.push(el('p', undefined, t('ref.play.anyContent')));
    } else if (!auto.hasModel) {
      parts.push(el('p', undefined, t('ref.play.noModel')));
    } else {
      const model = el('p', 'ref-model');
      model.append(createEl('code', { text: auto.modelText }));
      parts.push(model);
    }
    if (auto.mixed) parts.push(el('p', 'ref-hint', t('ref.play.mixed')));
    for (const a of auto.approximations) parts.push(el('p', 'ref-warn', t(`ref.play.approx.${a}`)));

    const state = stateOf(node, auto);
    const allowed = state === undefined ? [] : auto.allowed(state);
    const nextNames = new Set(allowed.map((a) => a.name));
    if (auto.hasModel && node.target !== undefined)
      parts.push(railroad(auto, node.target, nextNames));

    if (auto.hasModel) {
      // Written so far.
      parts.push(
        createEl('h5', {
          className: 'ref-play-h',
          text: t('ref.play.written', { count: node.children.length }),
        }),
      );
      const list = createEl('ol', {
        className: 'ref-play-written',
        attrs: { id: 'ref-play-written' },
      });
      node.children.forEach((c) => {
        const li = createEl('li');
        if (c.target !== undefined && c.name !== '*') {
          const b = textButton(c.name, () => {
            path = [...path, c];
            render();
          });
          b.setAttribute('aria-label', t('ref.play.descend', { name: c.name }));
          b.dataset['name'] = c.name;
          li.append(b);
          if (c.children.length > 0) li.append(` (${c.children.length})`);
        } else {
          li.append(c.name === '*' ? t('ref.play.anyShort') : c.name);
        }
        list.appendChild(li);
      });
      if (node.children.length === 0) parts.push(el('p', 'ref-hint', t('ref.play.nothingYet')));
      else parts.push(list);
      const actions = el('div', 'ref-actions');
      const undo = textButton(
        t('ref.play.undo'),
        () => {
          node.children.pop();
          render();
        },
        'ref-play-undo',
      );
      undo.disabled = node.children.length === 0;
      const clear = textButton(t('ref.play.clear'), () => {
        node.children = [];
        render();
      });
      clear.disabled = node.children.length === 0;
      actions.append(undo, clear);
      parts.push(actions);

      // What may come next.
      const end = state !== undefined && auto.canEnd(state);
      parts.push(
        createEl('h5', { className: 'ref-play-h', text: t('ref.play.next') }),
        el(
          'p',
          end ? 'ref-play-end' : 'ref-warn',
          end ? t('ref.play.canEnd') : t('ref.play.cannotEnd'),
        ),
      );
      const nextBox = el('div', 'ref-actions');
      nextBox.id = 'ref-play-next';
      for (const a of allowed) {
        const b = textButton(allowedLabel(a), () => {
          if (node.children.length >= MAX_CHILDREN) return;
          node.children.push({
            name: a.name,
            ...(a.target !== undefined ? { target: a.target } : {}),
            children: [],
          });
          live.textContent = t('ref.play.added', { name: allowedLabel(a) });
          render();
          root.querySelector<HTMLElement>('#ref-play-next button')?.focus();
        });
        b.dataset['name'] = a.name;
        nextBox.appendChild(b);
      }
      if (allowed.length === 0)
        nextBox.appendChild(el('span', 'ref-hint', t('ref.play.nothingMore')));
      parts.push(nextBox);

      // Check a typed sequence.
      const seqId = 'ref-play-seq';
      const seqInput = createEl('input', { attrs: { id: seqId, type: 'text', size: '50' } });
      const result = el('div', 'ref-play-result');
      result.id = 'ref-play-result';
      const runCheck = (): void => {
        const names = seqInput.value.split(/[\s,]+/).filter((s) => s !== '');
        const r = checkSequence(auto, names);
        if (r.ok) {
          result.replaceChildren(
            el('p', 'ref-play-end', t('ref.play.check.ok', { count: names.length })),
          );
          return;
        }
        const at = r.failAt ?? 0;
        const expected = r.expected.map(allowedLabel).join(', ') || '—';
        const msg =
          r.reason === 'incomplete'
            ? t('ref.play.check.incomplete', { expected })
            : t(`ref.play.check.${r.reason ?? 'order'}`, {
                name: names[at] ?? '',
                position: at + 1,
                expected,
              });
        result.replaceChildren(el('p', 'ref-warn', msg));
      };
      seqInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') runCheck();
      });
      const row = el('div', 'ref-filter');
      row.append(
        createEl('label', { text: t('ref.play.check.label'), attrs: { for: seqId } }),
        seqInput,
        textButton(t('ref.play.check.run'), runCheck, 'ref-play-check'),
      );
      parts.push(
        createEl('h5', { className: 'ref-play-h', text: t('ref.play.check.title') }),
        row,
        result,
      );
    }
    body.replaceChildren(...parts);
    renderXml();
  };

  const start = (key: string): void => {
    const d = index.byKey.get(key);
    if (d === undefined) return;
    pick.value = key;
    tree = { name: d.name, target: { kind: 'decl', key }, children: [] };
    path = [tree];
    xmlOut.hidden = true;
    render();
  };
  pick.addEventListener('change', () => start(pick.value));

  const showXml = textButton(
    t('ref.play.showXml'),
    () => {
      xmlOut.hidden = !xmlOut.hidden;
      renderXml();
    },
    'ref-play-show-xml',
  );
  const openXml = textButton(
    t('ref.play.openXml'),
    () => {
      if (tree !== undefined)
        env.openInTab(serializeComposed(index, tree), `${tree.name}-composed.xml`);
    },
    'ref-play-open-xml',
  );

  const head = el('div', 'ref-filter');
  head.append(
    createEl('label', { text: t('ref.play.pick'), attrs: { for: pickId } }),
    pick,
    showXml,
    openXml,
  );
  root.append(el('p', 'ref-hint', t('ref.play.hint')), head, crumbs, live, body, xmlOut);

  let started = false;
  return {
    el: root,
    refresh: () => {
      if (!started) {
        started = true;
        const rootName = suggestRootElements(index)[0];
        const first = rootName !== undefined ? `element:${rootName}` : candidates[0]?.key;
        if (tree === undefined && first !== undefined) start(first);
        return;
      }
      render();
    },
    select: (key: string) => {
      started = true;
      start(key);
    },
  };
}
