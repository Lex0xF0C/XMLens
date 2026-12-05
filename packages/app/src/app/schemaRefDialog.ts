/**
 * Schema reference: a declaration-centred, read-only reading aid for an XSD. Tabs give reference
 * cards (like a generated specification), "where can this be written", type/group lineage,
 * attribute and vocabulary tables with neutral observations, a minimal sample generator, and a
 * review-note ledger. Nothing is edited and nothing leaves the browser; notes stay in local storage.
 */
import {
  buildXsdIndex,
  findXsdObservations,
  type XsdIndex,
  type XsdObservations,
} from '@xmlens/core';
import { triggerBlobDownload } from '../saveXml';
import { loadProjectSchemaTexts } from '../xsd/projectSchemaTexts';
import { createEl } from './dom';
import { openGeneratedTab } from './resultTab';
import { SCHEMA_REF_TABS, type SchemaRefTab } from './schemaRefDom';
import { createCardView } from './schemaRef/cardView';
import { ELEMENT_NAME_PREFIX, NoteStore, type RefEnv, type RefView } from './schemaRef/env';
import { createLineageView } from './schemaRef/lineageView';
import { createNotesView } from './schemaRef/notesView';
import { createSampleView } from './schemaRef/sampleView';
import { createVocabularyView } from './schemaRef/vocabularyView';
import { createWhereView } from './schemaRef/whereView';
import type { AppActions, AppContext } from './context';

interface HistoryEntry {
  readonly tab: 'card' | 'where';
  readonly key: string;
}

export function createSchemaRefDialog(ctx: AppContext): Pick<AppActions, 'applySchemaRefLocale'> {
  const { state, t } = ctx;
  const d = ctx.dom.schemaRef;

  let index: XsdIndex | null = null;
  let notes: NoteStore | null = null;
  let observations: XsdObservations | null = null;
  let views = new Map<SchemaRefTab, RefView>();
  let activeTab: SchemaRefTab = 'card';
  let history: HistoryEntry[] = [];
  let cursor = -1;
  let loadSeq = 0;

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const updateNav = (): void => {
    d.backBtn.disabled = cursor <= 0;
    d.forwardBtn.disabled = cursor < 0 || cursor >= history.length - 1;
  };

  const showTab = (id: SchemaRefTab, options?: { focus?: boolean }): void => {
    activeTab = id;
    for (const [tabId, btn] of d.tabButtons) {
      const on = tabId === id;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
      const panel = d.panels.get(tabId);
      if (panel !== undefined) panel.hidden = !on;
    }
    if (id === 'notes' || id === 'sample') views.get(id)?.refresh();
    if (options?.focus === true) d.tabButtons.get(id)?.focus();
  };

  const go = (entry: HistoryEntry): void => {
    if (entry.tab === 'card') {
      (views.get('card') as ReturnType<typeof createCardView> | undefined)?.select(entry.key);
      views.get('sample')?.select?.(entry.key);
    } else {
      (views.get('where') as ReturnType<typeof createWhereView> | undefined)?.select(entry.key);
    }
    showTab(entry.tab);
    updateNav();
  };

  const navigate = (entry: HistoryEntry): void => {
    const current = history[cursor];
    if (current === undefined || current.tab !== entry.tab || current.key !== entry.key) {
      history = [...history.slice(0, cursor + 1), entry].slice(-100);
      cursor = history.length - 1;
    }
    go(entry);
  };

  const describeKey = (key: string): string => {
    if (key.startsWith(ELEMENT_NAME_PREFIX)) {
      return `${t('ref.kind.elementName')} ${key.slice(ELEMENT_NAME_PREFIX.length)}`;
    }
    const decl = index?.byKey.get(key);
    if (decl === undefined) return key;
    return `${t(`ref.kind.${decl.kind}`)} ${decl.name}`;
  };

  const requestImport = (): Promise<string | undefined> =>
    new Promise((resolve) => {
      const input = createEl('input', {
        attrs: { type: 'file', accept: '.json,application/json' },
      });
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file === undefined || file.size > 2_000_000) {
          resolve(undefined);
          return;
        }
        void file.text().then(resolve, () => resolve(undefined));
      });
      input.addEventListener('cancel', () => resolve(undefined));
      input.click();
    });

  const buildViews = (): void => {
    if (index === null || notes === null) return;
    const idx = index;
    const env: RefEnv = {
      t,
      index: idx,
      observations: () => (observations ??= findXsdObservations(idx)),
      notes,
      openDecl: (key) => navigate({ tab: 'card', key }),
      openName: (name) => navigate({ tab: 'where', key: name }),
      jumpTo: (decl) => {
        if (decl.offset === undefined) return;
        d.dialog.close();
        state.editor?.setSelection(decl.offset, { focus: true, scrollIntoView: true });
      },
      describeKey,
      download: (text, fileName, mime) =>
        triggerBlobDownload(new TextEncoder().encode(text), fileName, mime),
      openInTab: (text, fileName) => {
        d.dialog.close();
        openGeneratedTab(ctx, text, fileName);
      },
      say,
      requestImport,
    };
    views = new Map<SchemaRefTab, RefView>([
      ['card', createCardView(env)],
      ['where', createWhereView(env)],
      ['lineage', createLineageView(env)],
      ['vocab', createVocabularyView(env)],
      ['sample', createSampleView(env)],
      ['notes', createNotesView(env)],
    ]);
    for (const [id, view] of views) d.panels.get(id)?.replaceChildren(view.el);
    notes.subscribe(() => {
      views.get('card')?.refresh();
      views.get('where')?.refresh();
    });
  };

  const clearViews = (): void => {
    views = new Map();
    for (const panel of d.panels.values()) panel.replaceChildren();
  };

  const applySchemaRefLocale = (): void => {
    d.openBtn.textContent = t('toolbar.schemaRef');
    d.title.textContent = t('ref.dialog.title');
    d.intro.textContent = t('ref.dialog.intro');
    d.backBtn.textContent = t('ref.back');
    d.forwardBtn.textContent = t('ref.forward');
    d.closeBtn.textContent = t('ref.close');
    for (const id of SCHEMA_REF_TABS) {
      const btn = d.tabButtons.get(id);
      if (btn !== undefined) btn.textContent = t(`ref.tab.${id}`);
    }
    if (index !== null && d.dialog.open) {
      buildViews();
      const entry = history[cursor];
      if (entry !== undefined) go(entry);
      showTab(activeTab);
    }
  };

  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    ctx.actions.saveActiveEditorSnapshot();
    const text = state.editor?.getText() ?? '';
    const additionalSchemas = await loadProjectSchemaTexts(ctx);
    if (seq !== loadSeq) return;
    const result = buildXsdIndex(text, { additionalSchemas });
    history = [];
    cursor = -1;
    observations = null;
    updateNav();
    if (!result.ok) {
      index = null;
      notes = null;
      clearViews();
      say(t(`diagram.error.${result.reason}`));
      return;
    }
    say('');
    index = result.index;
    const storage = ((): Storage | null => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    })();
    notes = new NoteStore(result.index.targetNamespace, storage);
    buildViews();
    const first = result.index.decls[0];
    if (first !== undefined) navigate({ tab: 'card', key: first.key });
    showTab('card');
  };

  d.openBtn.addEventListener('click', () => {
    applySchemaRefLocale();
    say('');
    index = null;
    clearViews();
    activeTab = 'card';
    showTab('card');
    if (!d.dialog.open) d.dialog.showModal();
    d.tabButtons.get('card')?.focus();
    void load();
  });
  for (const id of SCHEMA_REF_TABS) {
    d.tabButtons.get(id)?.addEventListener('click', () => showTab(id));
    d.tabButtons.get(id)?.addEventListener('keydown', (e) => {
      const i = SCHEMA_REF_TABS.indexOf(id);
      const last = SCHEMA_REF_TABS.length - 1;
      const next =
        e.key === 'ArrowRight'
          ? SCHEMA_REF_TABS[i === last ? 0 : i + 1]
          : e.key === 'ArrowLeft'
            ? SCHEMA_REF_TABS[i === 0 ? last : i - 1]
            : e.key === 'Home'
              ? SCHEMA_REF_TABS[0]
              : e.key === 'End'
                ? SCHEMA_REF_TABS[last]
                : undefined;
      if (next !== undefined) {
        e.preventDefault();
        showTab(next, { focus: true });
      }
    });
  }
  d.backBtn.addEventListener('click', () => {
    if (cursor > 0) {
      cursor -= 1;
      const entry = history[cursor];
      if (entry !== undefined) go(entry);
    }
  });
  d.forwardBtn.addEventListener('click', () => {
    if (cursor < history.length - 1) {
      cursor += 1;
      const entry = history[cursor];
      if (entry !== undefined) go(entry);
    }
  });
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    loadSeq += 1;
    d.openBtn.focus();
  });

  return { applySchemaRefLocale };
}
