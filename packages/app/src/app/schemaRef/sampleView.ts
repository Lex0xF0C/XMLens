import { generateXsdSample } from '@xmlens/core';
import { createEl } from '../dom';
import { el, textButton, type RefEnv, type RefView } from './env';

/** Minimal example instance of a global element, to read a definition as a concrete document. */
export function createSampleView(env: RefEnv): RefView & { select(key: string): void } {
  const { t, index } = env;
  const root = el('div', 'ref-pane');
  const controls = el('div', 'ref-filter');
  const selId = 'ref-sample-element';
  const selLabel = createEl('label', { text: t('ref.sample.element'), attrs: { for: selId } });
  const select = createEl('select', { className: 'tb-select', attrs: { id: selId } });
  for (const d of index.decls.filter((x) => x.kind === 'element')) {
    select.appendChild(createEl('option', { text: d.name, attrs: { value: d.key } }));
  }
  const check = (id: string, label: string, checked: boolean) => {
    const wrap = el('div', 'diff-check');
    const input = createEl('input', { attrs: { id, type: 'checkbox' } });
    input.checked = checked;
    wrap.append(input, createEl('label', { text: label, attrs: { for: id } }));
    return { wrap, input };
  };
  const optional = check('ref-sample-optional', t('ref.sample.optional'), false);
  const comments = check('ref-sample-comments', t('ref.sample.comments'), true);
  controls.append(selLabel, select, optional.wrap, comments.wrap);
  const note = el('p', 'ref-hint', t('ref.sample.note'));
  const status = createEl('p', {
    className: 'ref-count',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const out = createEl('pre', {
    className: 'ref-sample',
    attrs: { id: 'ref-sample-output', tabindex: '0', 'aria-label': t('ref.sample.output') },
  });
  const actions = el('div', 'ref-actions');
  let current = '';
  const copy = textButton(t('ref.sample.copy'), () => {
    void navigator.clipboard?.writeText(current).then(
      () => env.say(t('ref.sample.copied')),
      () => env.say(t('ref.sample.copyFailed')),
    );
  });
  const open = textButton(
    t('ref.sample.openTab'),
    () => {
      if (current !== '')
        env.openInTab(current, `${select.selectedOptions[0]?.textContent ?? 'sample'}-sample.xml`);
    },
    'ref-sample-open',
  );
  actions.append(copy, open);
  root.append(controls, note, status, actions, out);

  const render = (): void => {
    const r = generateXsdSample(index, select.value, {
      includeOptional: optional.input.checked,
      comments: comments.input.checked,
    });
    current = r?.xml ?? '';
    out.textContent = current === '' ? t('ref.sample.none') : current;
    status.textContent = r?.truncated === true ? t('ref.sample.truncated') : '';
    copy.disabled = open.disabled = current === '';
  };
  for (const c of [select, optional.input, comments.input]) c.addEventListener('change', render);
  render();
  return {
    el: root,
    refresh: render,
    select: (key: string) => {
      if (index.byKey.get(key)?.kind === 'element') {
        select.value = key;
        render();
      }
    },
  };
}
