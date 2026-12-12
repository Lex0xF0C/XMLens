import {
  CONTENT_KINDS,
  DEFAULT_REL_KINDS,
  analyzeReachability,
  buildDeclGraph,
  buildXsdOverview,
  hubRows,
  type LayerMap,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const HUB_LIMIT = 8;

const percent = (part: number, whole: number): string =>
  whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`;

/**
 * The first tab of the schema reference: what this schema is at a glance (size, root candidates,
 * design style, content kinds, hubs, documentation coverage) with links into the detailed tabs.
 * Computed once per schema; counts only.
 */
export function createOverviewView(env: RefEnv, layers: () => LayerMap): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane ref-overview');
  root.id = 'ref-overview';
  let rendered = false;

  const section = (id: string, title: string, ...body: Node[]): HTMLElement => {
    const s = createEl('section', {
      className: 'ref-section',
      attrs: { 'aria-labelledby': `ref-ov-${id}` },
    });
    s.append(createEl('h4', { className: 'ref-h', text: title, attrs: { id: `ref-ov-${id}` } }));
    s.append(...body);
    return s;
  };

  const render = (): void => {
    const map = layers();
    const o = buildXsdOverview(index, map);
    const parts: Node[] = [];

    // Size.
    const size = tableOf(
      [t('ref.ov.col.kind'), t('ref.ov.col.main'), t('ref.ov.col.total')],
      t('ref.ov.size'),
    );
    for (const c of o.counts) {
      if (c.total === 0) continue;
      size.body.appendChild(row(t(`ref.kind.${c.kind}`), String(c.main), String(c.total)));
    }
    parts.push(
      section(
        'size',
        t('ref.ov.size'),
        el(
          'p',
          'ref-hint',
          t('ref.ov.namespace', {
            ns: o.targetNamespace === '' ? t('ref.ov.noNamespace') : o.targetNamespace,
            elements: o.elementNames,
            attributes: o.attributeNames,
          }),
        ),
        size.table,
      ),
    );

    // Roots.
    const roots = tableOf(
      [t('ref.ov.col.root'), t('ref.ov.col.reach'), t('ref.ov.col.actions')],
      t('ref.ov.roots'),
    );
    for (const r of o.roots.slice(0, 20)) {
      const actions = el('span', 'ref-actions');
      actions.append(
        linkButton(t('ref.ov.showLayers'), () => env.openLayers(r.name)),
        linkButton(t('ref.card.relations'), () => env.openRelations(r.key)),
      );
      roots.body.appendChild(
        row(
          linkButton(r.name, () => env.openDecl(r.key)),
          t('ref.ov.reachValue', {
            count: r.reach,
            share: percent(r.reach, o.elementNames),
          }),
          actions,
        ),
      );
    }
    parts.push(
      section(
        'roots',
        t('ref.ov.roots'),
        el('p', 'ref-hint', t('ref.ov.roots.hint')),
        o.roots.length === 0 ? el('p', undefined, t('ref.review.none')) : roots.table,
        ...(o.roots.length > 20
          ? [el('p', 'ref-hint', t('ref.ov.more', { count: o.roots.length - 20 }))]
          : []),
      ),
    );

    // Design style.
    const s = o.style;
    const facts = createEl('dl', { className: 'ref-facts' });
    const fact = (label: string, value: string): void => {
      facts.append(createEl('dt', { text: label }), createEl('dd', { text: value }));
    };
    fact(
      t('ref.ov.style.globalElements'),
      t('ref.ov.style.share', {
        part: s.globalElements,
        whole: s.globalElements + s.localElements,
        share: percent(s.globalElements, s.globalElements + s.localElements),
      }),
    );
    fact(
      t('ref.ov.style.namedTypes'),
      t('ref.ov.style.share', {
        part: s.namedComplexTypes,
        whole: s.namedComplexTypes + s.anonymousComplexTypes,
        share: percent(s.namedComplexTypes, s.namedComplexTypes + s.anonymousComplexTypes),
      }),
    );
    const styleName = el('p', 'ref-ov-style');
    styleName.append(
      createEl('strong', { text: t(`ref.ov.style.${s.style}`) }),
      document.createTextNode(` ${t(`ref.ov.style.${s.style}.hint`)}`),
    );
    styleName.dataset['style'] = s.style;
    parts.push(
      section(
        'style',
        t('ref.ov.style'),
        styleName,
        facts,
        el('p', 'ref-hint', t('ref.ov.style.hint')),
      ),
    );

    // Content kinds and recursion.
    const kinds = tableOf([t('ref.ov.col.content'), t('ref.ov.col.names')], t('ref.ov.content'));
    for (const k of CONTENT_KINDS) {
      const n = o.contentKinds.get(k) ?? 0;
      if (n === 0) continue;
      kinds.body.appendChild(row(t(`ref.layer.kind.${k}`), String(n)));
    }
    parts.push(
      section(
        'content',
        t('ref.ov.content'),
        kinds.table,
        el(
          'p',
          undefined,
          t('ref.ov.recursion', { count: o.recursiveNames, groups: map.cycles.length }),
        ),
        ...(o.varyingKindNames > 0
          ? [el('p', 'ref-warn', t('ref.ov.varying', { count: o.varyingKindNames }))]
          : []),
        textButton(t('ref.ov.openLayers'), () => env.openLayers(), 'ref-ov-open-layers'),
      ),
    );

    // Hubs.
    const hubs = hubRows(buildDeclGraph(index), { kinds: new Set(DEFAULT_REL_KINDS) }).slice(
      0,
      HUB_LIMIT,
    );
    const hubTable = tableOf(
      [t('ref.review.col.declaration'), t('ref.ov.col.impact'), t('ref.ov.col.documented')],
      t('ref.ov.hubs'),
    );
    for (const h of hubs) {
      const decl = index.byKey.get(h.id);
      hubTable.body.appendChild(
        row(
          linkButton(env.describeKey(h.id), () => env.openRelations(h.id)),
          String(h.impact),
          decl?.documentation !== undefined ? t('ref.yes') : t('ref.ov.no'),
        ),
      );
    }
    parts.push(
      section(
        'hubs',
        t('ref.ov.hubs'),
        el('p', 'ref-hint', t('ref.ov.hubs.hint')),
        hubs.length === 0 ? el('p', undefined, t('ref.review.none')) : hubTable.table,
      ),
    );

    // Documentation coverage.
    const docs = tableOf(
      [t('ref.ov.col.kind'), t('ref.ov.col.documented'), t('ref.ov.col.share')],
      t('ref.ov.docs'),
    );
    for (const c of o.documentation) {
      docs.body.appendChild(
        row(
          t(`ref.kind.${c.kind}`),
          t('ref.ov.docs.value', { documented: c.documented, total: c.total }),
          percent(c.documented, c.total),
        ),
      );
    }
    const langText =
      o.languages.length === 0
        ? t('ref.ov.docs.noLanguages')
        : t('ref.ov.docs.languages', {
            list: o.languages
              .map((l) => `${l.lang === '' ? t('ref.ov.docs.noLang') : l.lang} (${l.count})`)
              .join(', '),
          });
    parts.push(section('docs', t('ref.ov.docs'), docs.table, el('p', 'ref-hint', langText)));

    // Where to look next.
    const obs = env.observations();
    const reach = analyzeReachability(
      index,
      o.roots.map((r) => r.name),
    );
    const next = tableOf([t('ref.ov.col.topic'), t('ref.ov.col.count')], t('ref.ov.next'));
    const nextRow = (label: string, count: number, tab: string): void => {
      next.body.appendChild(
        row(
          linkButton(label, () => env.openTab(tab)),
          String(count),
        ),
      );
    };
    nextRow(t('ref.obs.caseVariants'), obs.caseVariants.length, 'vocab');
    nextRow(t('ref.obs.similar'), obs.similarNames.length, 'vocab');
    nextRow(t('ref.obs.typeVariants'), obs.typeVariants.length, 'vocab');
    nextRow(t('ref.ov.next.undocumented'), obs.undocumented.length, 'vocab');
    nextRow(t('ref.ov.next.unreachable'), reach.unreachable.length, 'reach');
    nextRow(t('ref.ov.next.unusedTypes'), reach.unusedTypes.length, 'reach');
    parts.push(
      section('next', t('ref.ov.next'), el('p', 'ref-hint', t('ref.ov.next.hint')), next.table),
    );

    root.replaceChildren(el('p', 'ref-hint', t('ref.ov.hint')), ...parts);
  };

  return {
    el: root,
    refresh: () => {
      if (rendered) return;
      rendered = true;
      render();
    },
  };
}
