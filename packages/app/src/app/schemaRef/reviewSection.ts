import {
  WEAKNESS_CHECKS,
  prepareXsdReview,
  reviewAnnotations,
  reviewDescriptions,
  reviewWeaknesses,
  type AnnotationFinding,
  type DescriptionFinding,
  type WeakSpot,
  type WeaknessCheckId,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, type RefEnv } from './env';

const ROW_LIMIT = 200;

/**
 * "Consistency checks": whether each description starts with the name of the declaration it
 * belongs to, and a few semantically weak places in the schema. Results are prompts for a
 * reviewer; each row shows the two strings that were compared and links to the source line.
 */
export function createReviewSection(env: RefEnv): HTMLElement {
  const { t } = env;
  const root = el('section', 'ref-section');
  root.appendChild(el('h3', 'ref-h', t('ref.review.title')));
  root.appendChild(el('p', 'ref-hint', t('ref.review.hint')));

  const prepared = prepareXsdReview(env.schemaText());
  if (!prepared.ok) {
    root.appendChild(el('p', undefined, t('ref.review.unavailable')));
    return root;
  }
  const input = prepared.input;

  const lineLink = (line: number, offset: number): HTMLButtonElement =>
    linkButton(
      t('ref.review.line', { line }),
      () => env.jumpToOffset(offset),
      t('ref.review.jump'),
    );

  const cmp = (a: string, b: string): HTMLElement => {
    const c = el('span', 'ref-cmp');
    c.append(createEl('code', { text: a }), ' ≠ ', createEl('code', { text: b }));
    return c;
  };

  const declCell = (f: DescriptionFinding): Node => {
    const key = `${f.declKind}:${f.name}`;
    const label = `${t(`ref.kind.${f.declKind}`)} ${f.name}`;
    return env.index.byKey.has(key)
      ? linkButton(label, () => env.openDecl(key))
      : document.createTextNode(label);
  };

  // ---- descriptions -------------------------------------------------------------------------
  const descSection = (): HTMLElement => {
    const r = reviewDescriptions(input);
    const s = el('div', 'ref-review-group');
    s.appendChild(el('h4', 'ref-h', t('ref.review.desc.title')));
    s.appendChild(el('p', 'ref-hint', t('ref.review.desc.hint', { checked: r.checked })));
    const total = r.findings.length + r.swaps.length;
    if (total === 0) {
      s.appendChild(el('p', undefined, t('ref.review.none')));
      return s;
    }
    const { table, body } = tableOf(
      [
        t('ref.review.col.declaration'),
        t('ref.review.col.source'),
        t('ref.review.col.compared'),
        t('ref.review.col.kind'),
        t('ref.review.col.confidence'),
        t('ref.review.col.description'),
      ],
      t('ref.review.desc.title'),
    );
    let shown = 0;
    for (const sw of r.swaps) {
      if (shown++ >= ROW_LIMIT) break;
      for (const f of [sw.a, sw.b]) {
        body.appendChild(
          row(
            declCell(f),
            lineLink(f.line, f.offset),
            cmp(f.name, f.subject),
            t('ref.review.kind.swap', { other: f === sw.a ? sw.b.name : sw.a.name }),
            t('ref.review.conf.high'),
            f.excerpt,
          ),
        );
      }
    }
    for (const f of r.findings) {
      if (shown++ >= ROW_LIMIT) break;
      body.appendChild(
        row(
          declCell(f),
          lineLink(f.line, f.offset),
          cmp(f.name, f.subject),
          t(`ref.review.kind.${f.mismatch}`, { other: f.otherDeclaration ?? '' }),
          t(`ref.review.conf.${f.confidence}`),
          f.excerpt,
        ),
      );
    }
    s.appendChild(el('p', 'ref-count', t('ref.review.count', { count: total })));
    s.appendChild(table);
    if (total > ROW_LIMIT || r.truncated) s.appendChild(el('p', 'ref-hint', t('ref.review.more')));
    return s;
  };

  // ---- attribute mentions and structured names ----------------------------------------------
  const annSection = (): HTMLElement => {
    const r = reviewAnnotations(input, env.index);
    const s = el('div', 'ref-review-group');
    s.appendChild(el('h4', 'ref-h', t('ref.review.ann.title')));
    s.appendChild(
      el(
        'p',
        'ref-hint',
        t('ref.review.ann.hint', { mentions: r.checkedMentions, structured: r.checkedStructured }),
      ),
    );
    if (r.findings.length === 0) {
      s.appendChild(el('p', undefined, t('ref.review.none')));
      return s;
    }
    const { table, body } = tableOf(
      [
        t('ref.review.col.declaration'),
        t('ref.review.col.source'),
        t('ref.review.col.check'),
        t('ref.review.col.compared1'),
        t('ref.review.col.compared2'),
        t('ref.review.col.confidence'),
      ],
      t('ref.review.ann.title'),
    );
    for (const f of r.findings.slice(0, ROW_LIMIT) as readonly AnnotationFinding[]) {
      const key = `${f.declKind}:${f.name}`;
      const label = `${t(`ref.kind.${f.declKind}`)} ${f.name}`;
      const check = t(`ref.review.ann.check.${f.check}`);
      body.appendChild(
        row(
          env.index.byKey.has(key)
            ? linkButton(label, () => env.openDecl(key))
            : document.createTextNode(label),
          lineLink(f.line, f.offset),
          f.mismatch === undefined || f.check !== 'structuredName'
            ? check
            : `${check} (${t(`ref.review.kind.${f.mismatch}`, { other: '' })})`,
          f.evidence[0],
          f.evidence[1],
          t(`ref.review.conf.${f.confidence}`),
        ),
      );
    }
    s.appendChild(el('p', 'ref-count', t('ref.review.count', { count: r.findings.length })));
    s.appendChild(table);
    if (r.findings.length > ROW_LIMIT || r.truncated) {
      s.appendChild(el('p', 'ref-hint', t('ref.review.more')));
    }
    return s;
  };

  // ---- weaknesses ---------------------------------------------------------------------------
  const enabled = new Set<WeaknessCheckId>(WEAKNESS_CHECKS);
  const weakBox = el('div', 'ref-review-group');

  const spotTable = (
    label: string,
    spots: readonly (WeakSpot & { container?: string })[],
    cols: readonly [string, string],
    withContainer = false,
  ): HTMLElement => {
    const heads = [t('ref.review.col.name'), t('ref.review.col.source'), cols[0], cols[1]];
    if (withContainer) heads.splice(1, 0, t('ref.review.col.container'));
    const { table, body } = tableOf(heads, label);
    for (const sp of spots.slice(0, ROW_LIMIT)) {
      const cells: (string | Node)[] = [
        sp.name,
        lineLink(sp.line, sp.offset),
        sp.evidence[0],
        sp.evidence[1],
      ];
      if (withContainer) cells.splice(1, 0, sp.container ?? '');
      body.appendChild(row(...cells));
    }
    return table;
  };

  const renderWeak = (): void => {
    const r = reviewWeaknesses(input, { enabled: [...enabled] });
    const parts: Node[] = [];
    const block = (id: WeaknessCheckId, count: number, content: () => Node): void => {
      if (!enabled.has(id)) return;
      parts.push(el('h5', 'ref-h', `${t(`ref.review.weak.${id}`)} (${count})`));
      parts.push(el('p', 'ref-hint', t(`ref.review.weak.${id}.hint`)));
      parts.push(count === 0 ? el('p', undefined, t('ref.review.none')) : content());
    };
    block('anyUriRef', r.anyUriRef?.length ?? 0, () =>
      spotTable(t('ref.review.weak.anyUriRef'), r.anyUriRef ?? [], [
        t('ref.review.col.type'),
        t('ref.review.col.base'),
      ]),
    );
    if (enabled.has('noKeyref')) {
      const k = r.keyCounts;
      parts.push(
        el(
          'p',
          'ref-count',
          t('ref.review.keyCounts', { key: k.key, keyref: k.keyref, unique: k.unique }),
        ),
      );
      const refs = r.noKeyref?.referenceAttributes ?? [];
      block('noKeyref', refs.length, () =>
        spotTable(t('ref.review.weak.noKeyref'), refs, [
          t('ref.review.col.attribute'),
          t('ref.review.col.type'),
        ]),
      );
    }
    block('fixedVersion', r.fixedVersion?.spots.length ?? 0, () =>
      spotTable(t('ref.review.weak.fixedVersion'), r.fixedVersion?.spots ?? [], [
        t('ref.review.col.fixed'),
        t('ref.review.col.namespace'),
      ]),
    );
    block('unboundedChoice', r.unboundedChoice?.length ?? 0, () =>
      spotTable(
        t('ref.review.weak.unboundedChoice'),
        r.unboundedChoice ?? [],
        [t('ref.review.col.occurs'), t('ref.review.col.choice')],
        true,
      ),
    );
    if (r.truncated) parts.push(el('p', 'ref-hint', t('ref.review.more')));
    weakBox.querySelector('.ref-review-results')?.remove();
    const results = el('div', 'ref-review-results');
    results.append(...parts);
    weakBox.appendChild(results);
  };

  weakBox.appendChild(el('h4', 'ref-h', t('ref.review.weak.title')));
  const fieldset = createEl('fieldset', { className: 'ref-review-toggles' });
  fieldset.appendChild(createEl('legend', { text: t('ref.review.weak.choose') }));
  for (const id of WEAKNESS_CHECKS) {
    const label = createEl('label');
    const box = createEl('input', { attrs: { type: 'checkbox' } });
    box.checked = true;
    box.addEventListener('change', () => {
      if (box.checked) enabled.add(id);
      else enabled.delete(id);
      renderWeak();
    });
    label.append(box, ` ${t(`ref.review.weak.${id}`)}`);
    fieldset.appendChild(label);
  }
  weakBox.appendChild(fieldset);
  renderWeak();

  root.append(descSection(), annSection(), weakBox);
  return root;
}
