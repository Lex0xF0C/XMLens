import { createEl } from './dom';

/** DOM of the XPath side-inspector tab (text is set by `applyXPathLocale`). */
export function buildXPathDom() {
  const tabBtn = createEl('button', {
    className: 'tab-btn',
    attrs: {
      id: 'side-tab-xpath',
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      tabindex: '-1',
      'aria-controls': 'xpath-tabpanel',
    },
  });
  const body = createEl('div', {
    className: 'xpath-body',
    attrs: {
      id: 'xpath-tabpanel',
      role: 'tabpanel',
      'aria-labelledby': 'side-tab-xpath',
    },
  });
  body.hidden = true;

  const container = createEl('div', { className: 'xpath-container' });
  const form = createEl('form', { className: 'xpath-form', attrs: { novalidate: '' } });
  const exprLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'xpath-expression' },
  });
  const langRow = createEl('div', { className: 'xpath-row' });
  const langLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'xpath-language-select' },
  });
  const langSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'xpath-language-select' },
  });
  const lang10 = createEl('option', { attrs: { value: '1.0' } });
  const lang31 = createEl('option', { attrs: { value: '3.1' } });
  langSelect.append(lang10, lang31);
  langRow.append(langLabel, langSelect);
  const row = createEl('div', { className: 'xpath-row' });
  const input = createEl('input', {
    className: 'xpath-input',
    attrs: {
      id: 'xpath-expression',
      type: 'text',
      spellcheck: 'false',
      autocomplete: 'off',
      autocapitalize: 'off',
    },
  });
  const runBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'xpath-run-button', type: 'submit' },
  });
  row.append(input, runBtn);

  const nsDetails = createEl('details', { className: 'xpath-ns' });
  const nsSummary = createEl('summary');
  const nsHint = createEl('p', { className: 'xpath-hint' });
  const nsInput = createEl('textarea', {
    className: 'xpath-ns-input',
    attrs: {
      id: 'xpath-namespaces',
      rows: '3',
      spellcheck: 'false',
      autocomplete: 'off',
      wrap: 'off',
    },
  });
  nsDetails.append(nsSummary, nsHint, nsInput);
  form.append(langRow, exprLabel, row, nsDetails);

  const status = createEl('p', {
    className: 'xpath-status',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const errorDetails = createEl('details', { className: 'xpath-error-detail' });
  errorDetails.hidden = true;
  const errorSummary = createEl('summary');
  const errorPre = createEl('pre', { className: 'xpath-error-pre' });
  errorDetails.append(errorSummary, errorPre);
  const scalar = createEl('pre', { className: 'xpath-scalar' });
  scalar.hidden = true;
  const results = createEl('ul', { className: 'xpath-results' });

  container.append(form, status, errorDetails, scalar, results);
  body.appendChild(container);

  return {
    tabBtn,
    body,
    form,
    exprLabel,
    langLabel,
    langSelect,
    lang10,
    lang31,
    input,
    runBtn,
    nsSummary,
    nsHint,
    nsInput,
    status,
    errorDetails,
    errorSummary,
    errorPre,
    scalar,
    results,
  };
}

export type XPathDom = ReturnType<typeof buildXPathDom>;
