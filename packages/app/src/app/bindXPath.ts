/** XPath 1.0 query panel: evaluates in a worker, lists results, and jumps to source ranges. */
import type { XPath31EvalResult, XPathResultNode, XPathSequenceItem } from '@xmlens/core';
import { createXPath31WorkerClient, createXPathQueryWorkerClient } from '@xmlens/workers';
import { parseNamespaceBindings } from '../xpath/namespaceBindings';
import type { ValidationMessageKey } from '../validationView';
import type { AppActions, AppContext } from './context';
import { createEl } from './dom';

/** Longest scalar result text rendered in the panel. */
const MAX_SCALAR_CHARS = 5000;

interface ShownResult {
  readonly tabId: string;
  readonly text: string;
}

export function createXPathPanel(ctx: AppContext): Pick<AppActions, 'applyXPathLocale'> {
  const { state, t, actions } = ctx;
  const x = ctx.dom.xpath;

  const client = createXPathQueryWorkerClient(
    () =>
      new Worker(new URL('../../../workers/src/xmlWorker.ts', import.meta.url), {
        type: 'module',
      }),
  );
  // XPath 3.1 (fontoxpath) lives in its own short-lived worker and is only loaded when selected.
  const client31 = createXPath31WorkerClient(
    () =>
      new Worker(new URL('../../../workers/src/xpath31Worker.ts', import.meta.url), {
        type: 'module',
      }),
  );
  window.addEventListener('pagehide', () => {
    client.dispose();
    client31.dispose();
  });

  let running = false;
  let shown: ShownResult | null = null;
  let lastNodes: readonly XPathResultNode[] = [];
  /** Last status as a message key so it can be re-rendered on locale change. */
  let statusRender: (() => string) | null = null;

  const setStatus = (render: () => string): void => {
    statusRender = render;
    x.status.textContent = render();
  };

  const clearOutput = (): void => {
    x.results.replaceChildren();
    lastNodes = [];
    x.scalar.hidden = true;
    x.scalar.textContent = '';
    x.errorDetails.hidden = true;
    x.errorPre.textContent = '';
    shown = null;
  };

  const kindLabel = (kind: XPathResultNode['kind']): string =>
    t(`xpath.kind.${kind === 'pi' ? 'pi' : kind}` as ValidationMessageKey);

  const isStale = (): boolean => {
    if (!shown) {
      return false;
    }
    return shown.tabId !== state.tabsManager.activeTabId || shown.text !== state.editor?.getText();
  };

  const navigate = (node: XPathResultNode): void => {
    if (isStale()) {
      setStatus(() => t('xpath.status.stale'));
      return;
    }
    state.editor?.setSelectionRange(node.startOffset, node.endOffset, {
      focus: true,
      scrollIntoView: true,
    });
    actions.scheduleXPathLookupForTab(state.tabsManager.activeTabId, 0);
  };

  const renderNodes = (nodes: readonly XPathResultNode[]): void => {
    lastNodes = nodes;
    const items = nodes.map((node) => {
      const li = createEl('li', { className: 'xpath-result-item' });
      const btn = createEl('button', {
        className: 'xpath-result-btn',
        attrs: { type: 'button', title: node.path },
      });
      btn.append(
        createEl('span', { className: 'xpath-result-kind', text: kindLabel(node.kind) }),
        createEl('span', {
          className: 'xpath-result-name',
          text: node.name !== '' ? node.name : '',
        }),
        createEl('span', { className: 'xpath-result-preview', text: node.preview }),
        createEl('span', { className: 'xpath-result-path', text: node.path }),
      );
      btn.addEventListener('click', () => {
        navigate(node);
      });
      li.appendChild(btn);
      return li;
    });
    x.results.replaceChildren(...items);
  };

  const renderSequence = (items: readonly XPathSequenceItem[]): void => {
    lastNodes = [];
    x.results.replaceChildren(
      ...items.map((item) => {
        const li = createEl('li', { className: 'xpath-result-item' });
        if (item.type === 'node') {
          const node = item.node;
          const btn = createEl('button', {
            className: 'xpath-result-btn',
            attrs: { type: 'button', title: node.path },
          });
          btn.append(
            createEl('span', { className: 'xpath-result-kind', text: kindLabel(node.kind) }),
            createEl('span', { className: 'xpath-result-name', text: node.name }),
            createEl('span', { className: 'xpath-result-preview', text: node.preview }),
            createEl('span', { className: 'xpath-result-path', text: node.path }),
          );
          btn.addEventListener('click', () => {
            navigate(node);
          });
          li.appendChild(btn);
        } else {
          li.append(
            createEl('span', { className: 'xpath-result-kind', text: item.typeName }),
            createEl('span', { className: 'xpath-result-preview', text: item.text }),
          );
        }
        return li;
      }),
    );
  };

  const showError = (code: string, detail: string, position: number | undefined): void => {
    const key =
      code === 'XPATH_SYNTAX' && position !== undefined
        ? 'xpath.error.XPATH_SYNTAX_AT'
        : `xpath.error.${code}`;
    setStatus(() =>
      t(key as ValidationMessageKey, position !== undefined ? { position: position + 1 } : {}),
    );
    x.errorSummary.textContent = t('xpath.error.detail');
    x.errorPre.textContent = detail;
    x.errorDetails.hidden = false;
    x.status.classList.add('is-invalid');
  };

  const showResult = (result: XPath31EvalResult, tabId: string, text: string): void => {
    if (!result.ok) {
      if (result.reason === 'empty-document') {
        setStatus(() => t('xpath.status.emptyDocument'));
      } else if (result.reason === 'not-well-formed') {
        setStatus(() => t('xpath.status.notWellFormed'));
        x.status.classList.add('is-invalid');
      } else {
        showError(result.code, result.detail, result.position);
      }
      return;
    }
    shown = { tabId, text };
    if (result.kind === 'nodeset') {
      renderNodes(result.nodes);
      setStatus(() =>
        result.truncated
          ? t('xpath.status.nodesetTruncated', { total: result.total, shown: result.nodes.length })
          : t('xpath.status.nodeset', { count: result.total }),
      );
      return;
    }
    if (result.kind === 'sequence') {
      renderSequence(result.items);
      setStatus(() =>
        result.truncated
          ? t('xpath.status.sequenceTruncated', { total: result.total, shown: result.items.length })
          : t('xpath.status.sequence', { count: result.total }),
      );
      return;
    }
    const type = result.kind;
    setStatus(() =>
      t('xpath.status.scalar', { type: t(`xpath.type.${type}` as ValidationMessageKey) }),
    );
    x.scalar.textContent =
      result.text.length > MAX_SCALAR_CHARS
        ? `${result.text.slice(0, MAX_SCALAR_CHARS)}…`
        : result.text;
    x.scalar.hidden = false;
  };

  const setRunning = (value: boolean): void => {
    running = value;
    x.runBtn.textContent = value ? t('xpath.cancel') : t('xpath.evaluate');
    x.form.toggleAttribute('aria-busy', value);
  };

  const run = async (): Promise<void> => {
    if (running) {
      client.cancel();
      client31.cancel();
      return;
    }
    clearOutput();
    x.status.classList.remove('is-invalid');
    const expression = x.input.value;
    if (expression.trim() === '') {
      showError('XPATH_EMPTY', 'Expression is empty', undefined);
      x.errorDetails.hidden = true;
      return;
    }
    const parsed = parseNamespaceBindings(x.nsInput.value);
    if (!parsed.ok) {
      x.nsInput.closest('details')?.setAttribute('open', '');
      setStatus(() => t('xpath.namespaces.invalidLine', { line: parsed.line }));
      x.status.classList.add('is-invalid');
      return;
    }
    actions.saveActiveEditorSnapshot();
    const tabId = state.tabsManager.activeTabId;
    const text = state.editor?.getText() ?? '';
    setRunning(true);
    setStatus(() => t('xpath.status.running'));
    const outcome =
      x.langSelect.value === '3.1'
        ? await client31.evaluate(text, expression, parsed.bindings)
        : await client.evaluate(text, expression, { namespaces: parsed.bindings });
    setRunning(false);
    x.status.classList.remove('is-invalid');
    if (outcome.status === 'cancelled') {
      setStatus(() => t('xpath.status.cancelled'));
    } else if (outcome.status === 'timeout') {
      setStatus(() => t('xpath.status.timeout'));
      x.status.classList.add('is-invalid');
    } else if (outcome.status === 'error') {
      setStatus(() => t('xpath.status.workerError'));
      x.errorSummary.textContent = t('xpath.error.detail');
      x.errorPre.textContent = outcome.message;
      x.errorDetails.hidden = false;
      x.status.classList.add('is-invalid');
    } else {
      showResult(outcome.result, tabId, text);
    }
  };

  x.form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run();
  });

  // Arrow-key movement between result rows (every row stays a normal tab stop).
  x.results.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    const buttons = [...x.results.querySelectorAll<HTMLButtonElement>('.xpath-result-btn')];
    const idx = buttons.findIndex((b) => b === document.activeElement);
    if (idx < 0) {
      return;
    }
    event.preventDefault();
    const next = buttons[idx + (event.key === 'ArrowDown' ? 1 : -1)];
    next?.focus();
  });

  const applyXPathLocale = (): void => {
    x.tabBtn.textContent = t('sideTabs.xpath');
    x.exprLabel.textContent = t('xpath.expressionLabel');
    x.langLabel.textContent = t('xpath.language.label');
    x.lang10.textContent = t('xpath.language.v10');
    x.lang31.textContent = t('xpath.language.v31');
    x.runBtn.textContent = running ? t('xpath.cancel') : t('xpath.evaluate');
    x.nsSummary.textContent = t('xpath.namespaces.summary');
    x.nsHint.textContent = t('xpath.namespaces.hint');
    x.nsInput.setAttribute('aria-label', t('xpath.namespaces.label'));
    x.results.setAttribute('aria-label', t('xpath.results.label'));
    x.errorSummary.textContent = t('xpath.error.detail');
    if (lastNodes.length > 0) {
      renderNodes(lastNodes);
    }
    if (statusRender) {
      x.status.textContent = statusRender();
    } else {
      setStatus(() => t('xpath.status.idle'));
    }
  };

  return { applyXPathLocale };
}
