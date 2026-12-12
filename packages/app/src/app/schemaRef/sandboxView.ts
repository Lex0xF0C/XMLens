import {
  DEFAULT_REL_KINDS,
  buildDeclGraph,
  buildXsdIndex,
  diffXsdVersions,
  extractType,
  impactOf,
  listEditableParticles,
  renameDeclaration,
  setOccurs,
  toggleCompositor,
  type EditResult,
  type EditableParticle,
  type XsdDecl,
  type XsdVersionDiff,
} from '@xmlens/core';
import { createEl } from '../dom';
import { el, linkButton, row, tableOf, textButton, type RefEnv, type RefView } from './env';

const HISTORY_LIMIT = 50;
const IMPACT_LIST = 40;

/**
 * What-if edits (ADR-0026): a working copy of the active schema changed by a few operations
 * (rename with references, occurrences, sequence/choice, extract an inline type), never the
 * original. After each change the view shows the declaration-level difference, the declarations
 * affected through the original graph, and on request whether the copy compiles and which
 * scanned documents would stop being valid.
 */
export function createSandboxView(env: RefEnv): RefView {
  const { t, index } = env;
  const root = el('div', 'ref-pane ref-sandbox');
  root.id = 'ref-sandbox';
  const original = env.schemaText();
  let working = original;
  let history: { text: string; renamed: Map<string, string> }[] = [];
  const graph = buildDeclGraph(index);
  const kinds = new Set(DEFAULT_REL_KINDS);

  const decls = index.decls.filter((d) => d.inMain);
  const pickId = 'ref-sb-pick';
  const pick = createEl('select', { className: 'tb-select', attrs: { id: pickId } });
  for (const d of decls) {
    pick.appendChild(
      createEl('option', {
        text: `${d.name} (${t(`ref.kind.${d.kind}`)})`,
        attrs: { value: d.key },
      }),
    );
  }
  const status = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite', id: 'ref-sb-status' },
  });
  const editor = el('div', 'ref-sb-editor');
  const effects = el('div', 'ref-sb-effects');
  effects.id = 'ref-sb-effects';
  const checks = el('div', 'ref-sb-checks');
  checks.id = 'ref-sb-checks';
  checks.setAttribute('aria-live', 'polite');

  const selected = (): XsdDecl | undefined => index.byKey.get(pick.value);
  /** Current names of declarations renamed in the working copy, by original key. */
  const renamed = new Map<string, string>();
  const currentName = (d: XsdDecl): string => renamed.get(d.key) ?? d.name;

  const commit = (r: EditResult, label: string, rename?: [string, string]): void => {
    if (!r.ok) {
      status.textContent = t(`ref.sb.fail.${r.reason}`);
      return;
    }
    history = [...history, { text: working, renamed: new Map(renamed) }].slice(-HISTORY_LIMIT);
    working = r.text;
    if (rename !== undefined) renamed.set(rename[0], rename[1]);
    status.textContent = t('ref.sb.applied', { what: label, count: r.edits.length });
    checks.replaceChildren();
    render();
  };

  const renderEditor = (): void => {
    const d = selected();
    const parts: Node[] = [];
    if (d === undefined) {
      editor.replaceChildren();
      return;
    }
    // The declaration may have been renamed in the working copy; follow it by its current name.
    const name = currentName(d);
    const renameId = 'ref-sb-rename';
    const renameInput = createEl('input', {
      attrs: { id: renameId, type: 'text', size: '24', value: name },
    });
    renameInput.value = name;
    const renameRow = el('div', 'ref-filter');
    renameRow.append(
      createEl('label', { text: t('ref.sb.rename'), attrs: { for: renameId } }),
      renameInput,
      textButton(
        t('ref.sb.apply'),
        () =>
          commit(
            renameDeclaration(working, d.kind, name, renameInput.value.trim()),
            t('ref.sb.op.rename', { from: name, to: renameInput.value.trim() }),
            [d.key, renameInput.value.trim()],
          ),
        'ref-sb-rename-run',
      ),
    );
    parts.push(renameRow);
    const outside = d.usedBy.filter((u) => index.byKey.get(u.fromKey)?.inMain === false).length;
    if (outside > 0) parts.push(el('p', 'ref-warn', t('ref.sb.outsideRefs', { count: outside })));

    const particles = listEditableParticles(working, d.kind, name);
    if (typeof particles === 'string') {
      parts.push(el('p', 'ref-warn', t(`ref.sb.fail.${particles}`)));
    } else if (particles.length > 0) {
      parts.push(particleTable(particles));
    } else if (d.kind === 'element' || d.kind === 'complexType' || d.kind === 'group') {
      parts.push(el('p', 'ref-hint', t('ref.sb.noParticles')));
    }
    editor.replaceChildren(...parts);
  };

  const particleTable = (particles: readonly EditableParticle[]): HTMLElement => {
    const { table, body } = tableOf(
      [t('ref.sb.col.particle'), t('ref.sb.col.occurs'), t('ref.sb.col.actions')],
      t('ref.sb.particles'),
    );
    for (const p of particles) {
      const label = `${'  '.repeat(p.depth)}${p.kind === 'element' || p.kind === 'group' ? `${p.kind === 'group' ? '‹' : ''}${p.name ?? ''}${p.kind === 'group' ? '›' : ''}` : p.kind}`;
      const nameCell = el('span', 'ref-sb-particle', label);
      nameCell.style.paddingLeft = `${p.depth * 12}px`;
      const occurs = el('span', 'ref-sb-occurs');
      const min = createEl('input', {
        attrs: {
          type: 'text',
          size: '3',
          'aria-label': t('ref.sb.min', { name: label.trim() }),
          'data-offset': String(p.offset),
          'data-field': 'min',
        },
      });
      min.value = p.min;
      const max = createEl('input', {
        attrs: {
          type: 'text',
          size: '9',
          'aria-label': t('ref.sb.max', { name: label.trim() }),
          'data-offset': String(p.offset),
          'data-field': 'max',
        },
      });
      max.value = p.max;
      occurs.append(min, ' .. ', max);
      const actions = el('span', 'ref-actions');
      const applyOcc = textButton(t('ref.sb.applyOccurs'), () =>
        commit(
          setOccurs(working, p.offset, min.value.trim(), max.value.trim()),
          t('ref.sb.op.occurs', { name: label.trim(), min: min.value, max: max.value }),
        ),
      );
      applyOcc.setAttribute('aria-label', t('ref.sb.applyOccursFor', { name: label.trim() }));
      actions.append(applyOcc);
      if (p.kind === 'sequence' || p.kind === 'choice') {
        const other = p.kind === 'sequence' ? 'choice' : 'sequence';
        const b = textButton(t(`ref.sb.toggle.${other}`), () =>
          commit(toggleCompositor(working, p.offset), t(`ref.sb.toggle.${other}`)),
        );
        b.dataset['offset'] = String(p.offset);
        actions.append(b);
      }
      if (p.anonymousType) {
        const input = createEl('input', {
          attrs: {
            type: 'text',
            size: '14',
            'aria-label': t('ref.sb.extractName', { name: label.trim() }),
          },
        });
        input.value = `${(p.name ?? 'Item').replace(/^./, (c) => c.toUpperCase())}Type`;
        const b = textButton(t('ref.sb.extract'), () =>
          commit(
            extractType(working, p.offset, input.value.trim()),
            t('ref.sb.op.extract', { name: label.trim(), type: input.value.trim() }),
          ),
        );
        b.setAttribute('aria-label', t('ref.sb.extractFor', { name: label.trim() }));
        actions.append(input, b);
      }
      body.appendChild(row(nameCell, occurs, actions));
    }
    return table;
  };

  const renderEffects = (): void => {
    if (working === original) {
      effects.replaceChildren(el('p', 'ref-hint', t('ref.sb.unchanged')));
      return;
    }
    const after = buildXsdIndex(working, { additionalSchemas: env.additionalSchemas() });
    if (!after.ok) {
      effects.replaceChildren(el('p', 'ref-warn', t(`diagram.error.${after.reason}`)));
      return;
    }
    const diff: XsdVersionDiff = diffXsdVersions(index, after.index);
    const parts: Node[] = [
      el(
        'p',
        'ref-count',
        t('ref.sb.diffSummary', {
          added: diff.counts.added,
          removed: diff.counts.removed,
          changed: diff.counts.changed,
        }),
      ),
    ];
    const { table, body } = tableOf(
      [t('ref.sb.col.status'), t('ref.review.col.declaration'), t('ref.sb.col.what')],
      t('ref.sb.diff'),
    );
    for (const e of diff.entries.slice(0, 200)) {
      const what = [
        ...e.fields.map((f) => t(`ref.ver.field.${f.field}`)),
        ...[...new Set(e.members.map((m) => t(`ref.ver.section.${m.section}`)))],
      ].join(', ');
      const tr = row(t(`ref.ver.${e.status}`), `${t(`ref.kind.${e.kind}`)} ${e.name}`, what || '—');
      tr.dataset['status'] = e.status;
      body.appendChild(tr);
    }
    parts.push(table);

    // Declarations affected through the original graph.
    const affected = new Set<string>();
    for (const e of diff.entries) {
      if (e.status === 'added' || !graph.nodes.has(e.key)) continue;
      for (const k of impactOf(graph, e.key, { kinds, maxNodes: 5_000 }).distances.keys()) {
        if (k !== e.key) affected.add(k);
      }
    }
    const list = el('p', 'ref-names');
    [...affected].slice(0, IMPACT_LIST).forEach((k, i) => {
      if (i > 0) list.append(', ');
      list.append(linkButton(env.describeKey(k), () => env.openRelations(k)));
    });
    parts.push(
      el('h4', 'ref-h', t('ref.sb.impact', { count: affected.size })),
      el('p', 'ref-hint', t('ref.sb.impact.hint')),
      affected.size === 0 ? el('p', undefined, t('ref.review.none')) : list,
    );
    effects.replaceChildren(...parts);
  };

  const runChecks = async (withDocs: boolean): Promise<void> => {
    const texts = withDocs ? (env.usage.texts ?? []) : [];
    const encoder = new TextEncoder();
    const instances = (texts.length > 0 ? texts : ['<_/>']).slice(0, 100).map((x, i) => ({
      label: `doc${i + 1}`,
      bytes: encoder.encode(x),
    }));
    checks.replaceChildren(el('p', 'ref-hint', t('ref.sb.checking')));
    const cells = await env.runMatrix({
      schemas: [
        { kind: 'local', path: 'original.xsd' },
        { kind: 'local', path: 'working.xsd' },
      ],
      localFiles: [
        { path: 'original.xsd', bytes: encoder.encode(original) },
        { path: 'working.xsd', bytes: encoder.encode(working) },
      ],
      instances,
      onProgress: () => undefined,
      isCancelled: () => false,
    });
    const schemaError = (col: number): boolean =>
      cells.some((r) => r[col]?.status === 'schema-error');
    if (schemaError(0)) {
      checks.replaceChildren(el('p', 'ref-warn', t('ref.sb.check.originalFails')));
      return;
    }
    if (schemaError(1)) {
      checks.replaceChildren(el('p', 'ref-warn', t('ref.sb.check.workingFails')));
      return;
    }
    const parts: Node[] = [el('p', 'ref-play-end', t('ref.sb.check.compiles'))];
    if (texts.length > 0) {
      let broken = 0;
      let fixed = 0;
      for (const r of cells) {
        const before = r[0]?.status;
        const after = r[1]?.status;
        if (before === 'valid' && after === 'invalid') broken += 1;
        if (before === 'invalid' && after === 'valid') fixed += 1;
      }
      parts.push(
        el(
          'p',
          broken > 0 ? 'ref-warn' : undefined,
          t('ref.sb.check.docs', { total: instances.length, broken, fixed }),
        ),
      );
    }
    checks.replaceChildren(...parts);
  };

  const render = (): void => {
    renderEditor();
    renderEffects();
    undo.disabled = history.length === 0;
    reset.disabled = working === original;
    docsBtn.disabled = (env.usage.texts?.length ?? 0) === 0;
    docsBtn.textContent = t('ref.sb.checkDocs', { count: env.usage.texts?.length ?? 0 });
  };

  const undo = textButton(
    t('ref.sb.undo'),
    () => {
      const prev = history.pop();
      if (prev === undefined) return;
      working = prev.text;
      renamed.clear();
      for (const [k, v] of prev.renamed) renamed.set(k, v);
      status.textContent = t('ref.sb.undone');
      checks.replaceChildren();
      render();
    },
    'ref-sb-undo',
  );
  const reset = textButton(t('ref.sb.reset'), () => {
    history = [];
    working = original;
    renamed.clear();
    status.textContent = t('ref.sb.resetDone');
    checks.replaceChildren();
    render();
  });
  const open = textButton(
    t('ref.sb.open'),
    () => env.openInTab(working, 'schema-working-copy.xsd'),
    'ref-sb-open',
  );
  const compileBtn = textButton(
    t('ref.sb.checkCompile'),
    () => void runChecks(false),
    'ref-sb-compile',
  );
  const docsBtn = textButton('', () => void runChecks(true), 'ref-sb-docs');
  pick.addEventListener('change', () => {
    status.textContent = '';
    renderEditor();
  });

  const head = el('div', 'ref-filter');
  head.append(createEl('label', { text: t('ref.sb.pick'), attrs: { for: pickId } }), pick);
  const actions = el('div', 'ref-actions');
  actions.append(undo, reset, open, compileBtn, docsBtn);
  root.append(
    el('p', 'ref-hint', t('ref.sb.hint')),
    head,
    editor,
    status,
    actions,
    checks,
    el('h4', 'ref-h', t('ref.sb.effects')),
    effects,
  );
  let started = false;
  return {
    el: root,
    refresh: () => {
      if (!started) {
        started = true;
        const firstType = decls.find((d) => d.kind === 'complexType') ?? decls[0];
        if (firstType !== undefined) pick.value = firstType.key;
      }
      render();
    },
  };
}
