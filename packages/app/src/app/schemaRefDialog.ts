/**
 * Schema reference: a declaration-centred, read-only reading aid for an XSD. Tabs give reference
 * cards (like a generated specification), "where can this be written", type/group lineage,
 * attribute and vocabulary tables with neutral observations, a minimal sample generator, and a
 * review-note ledger. Nothing is edited and nothing leaves the browser; notes stay in local storage.
 */
import {
  buildLayerMap,
  buildXsdIndex,
  findXsdObservations,
  parseNoteSet,
  renderReferenceHtml,
  renderReferenceMarkdown,
  type InstanceUsage,
  type LayerMap,
  type ReferenceLabels,
  type VersionDiffStatus,
  type XsdIndex,
  type XsdNote,
  type XsdObservations,
} from '@xmlens/core';
import { triggerBlobDownload } from '../saveXml';
import { runValidationMatrix } from '../xsd/validationMatrix';
import {
  listProjectInstancePaths,
  listProjectSchemaPaths,
  loadProjectFileText,
  loadUnresolvedSchemaRefs,
  loadProjectSchemaClosure,
  loadProjectSchemaTexts,
} from '../xsd/projectSchemaTexts';
import { createEl } from './dom';
import { openGeneratedTab } from './resultTab';
import { SCHEMA_REF_TABS, type SchemaRefTab } from './schemaRefDom';
import { createCardView } from './schemaRef/cardView';
import { createCompareView } from './schemaRef/compareView';
import { ELEMENT_NAME_PREFIX, NoteStore, type RefEnv, type RefView } from './schemaRef/env';
import { createLineageView } from './schemaRef/lineageView';
import { createNotesView } from './schemaRef/notesView';
import { createSampleView } from './schemaRef/sampleView';
import { createVocabularyView } from './schemaRef/vocabularyView';
import { createVersionsView } from './schemaRef/versionsView';
import { createExtensionView } from './schemaRef/extensionView';
import { createProfileView } from './schemaRef/profileView';
import { createValuesView } from './schemaRef/valuesView';
import { createMatrixView } from './schemaRef/matrixView';
import { createReachView } from './schemaRef/reachView';
import { createRelationsView } from './schemaRef/relationsView';
import { createOverviewView } from './schemaRef/overviewView';
import { createLayersView } from './schemaRef/layersView';
import { createPlayView } from './schemaRef/playView';
import { createTypesView } from './schemaRef/typesView';
import { createUsageView } from './schemaRef/usageView';
import { createSandboxView } from './schemaRef/sandboxView';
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
  let notesLocation = '';
  let observations: XsdObservations | null = null;
  let layerMap: LayerMap | null = null;
  /** Instance structure scanned in the "In documents" tab, shown in the layer map too. */
  const usage: { current?: InstanceUsage; texts?: string[] } = {};
  let additional: readonly string[] = [];
  let schemaText = '';
  let views = new Map<SchemaRefTab, RefView>();
  let activeTab: SchemaRefTab = 'overview';
  let history: HistoryEntry[] = [];
  let cursor = -1;
  let loadSeq = 0;
  /** Result of the last version comparison, shared with the relations tab. */
  const changed: { status: Map<string, VersionDiffStatus>; label: string } = {
    status: new Map(),
    label: '',
  };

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
    if (
      id === 'overview' ||
      id === 'layers' ||
      id === 'play' ||
      id === 'types' ||
      id === 'sandbox' ||
      id === 'notes' ||
      id === 'sample' ||
      id === 'compare' ||
      id === 'versions' ||
      id === 'relations'
    )
      views.get(id)?.refresh();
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
    const decl = index?.byKey.get(entry.key);
    if (decl?.kind === 'element' && decl.inMain) state.schemaFocus = decl.name;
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
    const layers = (): LayerMap => (layerMap ??= buildLayerMap(idx));
    changed.status.clear();
    changed.label = '';
    const env: RefEnv = {
      t,
      index: idx,
      observations: () => (observations ??= findXsdObservations(idx)),
      notes,
      openDecl: (key) => navigate({ tab: 'card', key }),
      openName: (name) => navigate({ tab: 'where', key: name }),
      openRelations: (id) => {
        (views.get('relations') as ReturnType<typeof createRelationsView> | undefined)?.select(id);
        showTab('relations', { focus: true });
      },
      openLayers: (name) => {
        const view = views.get('layers') as ReturnType<typeof createLayersView> | undefined;
        if (name !== undefined) view?.select(name);
        showTab('layers', { focus: true });
      },
      openPlay: (key) => {
        (views.get('play') as ReturnType<typeof createPlayView> | undefined)?.select(key);
        showTab('play', { focus: true });
      },
      openTab: (id) => {
        const tab = SCHEMA_REF_TABS.find((x) => x === id);
        if (tab !== undefined) showTab(tab, { focus: true });
      },
      changed,
      usage,
      additionalSchemas: () => additional,
      openCompare: (key) => {
        (views.get('compare') as ReturnType<typeof createCompareView> | undefined)?.select(key);
        showTab('compare', { focus: true });
      },
      notesLocation,
      jumpTo: (decl) => {
        if (decl.offset === undefined) return;
        d.dialog.close();
        state.editor?.setSelection(decl.offset, { focus: true, scrollIntoView: true });
      },
      schemaText: () => schemaText,
      jumpToOffset: (offset) => {
        d.dialog.close();
        state.editor?.setSelection(offset, { focus: true, scrollIntoView: true });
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
      listProjectSchemas: () => listProjectSchemaPaths(ctx),
      listProjectInstances: () => listProjectInstancePaths(ctx),
      loadProjectText: (path) => loadProjectFileText(ctx, path),
      runMatrix: (req) => runValidationMatrix(ctx, req),
      cancelMatrix: () => ctx.clients.xsdWorkerClient.cancel(),
      unresolvedImports: () => loadUnresolvedSchemaRefs(ctx),
      loadProjectSchema: (path) => loadProjectSchemaClosure(ctx, path),
    };
    views = new Map<SchemaRefTab, RefView>([
      ['overview', createOverviewView(env, layers)],
      ['card', createCardView(env)],
      ['where', createWhereView(env)],
      ['layers', createLayersView(env, layers)],
      ['play', createPlayView(env)],
      ['types', createTypesView(env)],
      ['usage', createUsageView(env)],
      ['sandbox', createSandboxView(env)],
      ['relations', createRelationsView(env)],
      ['reach', createReachView(env)],
      ['extension', createExtensionView(env)],
      ['profile', createProfileView(env)],
      ['values', createValuesView(env)],
      ['matrix', createMatrixView(env)],
      ['lineage', createLineageView(env)],
      ['compare', createCompareView(env)],
      ['versions', createVersionsView(env)],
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
    d.exportMdBtn.textContent = t('ref.export.md');
    d.exportHtmlBtn.textContent = t('ref.export.html');
    for (const id of SCHEMA_REF_TABS) {
      const btn = d.tabButtons.get(id);
      if (btn !== undefined) btn.textContent = t(`ref.tab.${id}`);
    }
    for (const [group, label] of d.groupLabels) label.textContent = t(`ref.tabGroup.${group}`);
    if (index !== null && d.dialog.open) {
      buildViews();
      const entry = history[cursor];
      if (entry !== undefined) go(entry);
      showTab(activeTab);
    }
  };

  const referenceLabels = (): ReferenceLabels => ({
    title: t('ref.export.title'),
    lang: state.locale,
    kinds: {
      element: t('ref.kind.element'),
      complexType: t('ref.kind.complexType'),
      simpleType: t('ref.kind.simpleType'),
      group: t('ref.kind.group'),
      attributeGroup: t('ref.kind.attributeGroup'),
      attribute: t('ref.kind.attribute'),
    },
    roles: {
      type: t('ref.role.type'),
      ref: t('ref.role.ref'),
      base: t('ref.role.base'),
      group: t('ref.role.group'),
      attributeGroup: t('ref.role.attributeGroup'),
      substitutionGroup: t('ref.role.substitutionGroup'),
      attributeType: t('ref.role.attributeType'),
      memberType: t('ref.role.memberType'),
      itemType: t('ref.role.itemType'),
    },
    noDescription: t('ref.noDescription'),
    source: t('ref.fact.source'),
    line: (line: number) => t('ref.fact.line', { line }),
    otherFile: t('ref.fact.otherFile'),
    type: t('ref.fact.type'),
    derivation: {
      extension: t('ref.derivation.extension'),
      restriction: t('ref.derivation.restriction'),
    },
    substitution: t('ref.fact.substitution'),
    abstract: t('ref.fact.abstract'),
    nillable: t('ref.fact.nillable'),
    mixed: t('ref.fact.mixed'),
    yes: t('ref.yes'),
    defaultValue: t('ref.fact.default'),
    fixedValue: t('ref.fact.fixed'),
    model: t('ref.card.model'),
    children: t('ref.card.children'),
    attributes: t('ref.card.attributes'),
    facets: t('ref.card.facets'),
    usedBy: t('ref.export.usedBy'),
    derived: t('ref.export.derived'),
    members: t('ref.export.members'),
    col: {
      name: t('ref.col.name'),
      type: t('ref.col.type'),
      occurrence: t('ref.col.occurrence'),
      use: t('ref.col.use'),
      constraints: t('ref.col.constraints'),
      origin: t('ref.col.origin'),
      description: t('ref.col.description'),
    },
    required: t('ref.required'),
    optional: t('ref.optional'),
    origin: {
      own: t('ref.origin.own'),
      base: t('ref.origin.base'),
      group: t('ref.origin.group'),
    },
    toc: t('ref.export.toc'),
  });

  const exportReference = (kind: 'md' | 'html'): void => {
    if (index === null) return;
    const text =
      kind === 'md'
        ? renderReferenceMarkdown(index, referenceLabels())
        : renderReferenceHtml(index, referenceLabels());
    triggerBlobDownload(
      new TextEncoder().encode(text),
      kind === 'md' ? 'schema-reference.md' : 'schema-reference.html',
      kind === 'md' ? 'text/markdown' : 'text/html',
    );
    say(t('ref.export.done'));
  };

  /**
   * Notes live next to the schema (`<schema path>.notes.json`) when the tab is bound to the current
   * Project, so they travel with ZIP/folder exports; otherwise in this browser's local storage.
   */
  const createNoteStore = async (namespace: string, seq: number): Promise<NoteStore> => {
    const storage = ((): Storage | null => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    })();
    const binding = state.projectBindings.get(state.tabsManager.activeTabId);
    const project = binding === undefined ? null : await ctx.actions.loadProjectContext();
    if (
      seq === loadSeq &&
      binding !== undefined &&
      project !== null &&
      binding.projectId === project.projectId
    ) {
      const path = `${binding.path}.notes.json`;
      const read = await project.fs.read(path);
      let initial: readonly XsdNote[] | undefined;
      let existed = false;
      if (read.ok) {
        existed = true;
        initial = parseNoteSet(new TextDecoder().decode(read.bytes))?.notes;
        if (initial === undefined) say(t('ref.notes.projectFileInvalid', { path }));
      } else if (read.error.code === 'not-found') {
        initial = [];
      }
      if (initial !== undefined) {
        let created = existed;
        notesLocation = t('ref.notes.locationProject', { path });
        const sink = (json: string): void => {
          void project.fs.write(path, new TextEncoder().encode(json)).then((r) => {
            if (!r.ok) {
              say(t('ref.notes.saveFailed'));
            } else if (!created) {
              created = true;
              void ctx.actions.refreshProject();
            }
          });
        };
        return new NoteStore(namespace, null, initial, sink);
      }
    }
    notesLocation = t('ref.notes.locationBrowser');
    return new NoteStore(namespace, storage);
  };

  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    ctx.actions.saveActiveEditorSnapshot();
    const text = state.editor?.getText() ?? '';
    schemaText = text;
    const additionalSchemas = await loadProjectSchemaTexts(ctx);
    if (seq !== loadSeq) return;
    const result = buildXsdIndex(text, { additionalSchemas });
    history = [];
    cursor = -1;
    observations = null;
    layerMap = null;
    delete usage.current;
    delete usage.texts;
    additional = additionalSchemas;
    updateNav();
    if (!result.ok) {
      index = null;
      notes = null;
      clearViews();
      d.exportMdBtn.disabled = true;
      d.exportHtmlBtn.disabled = true;
      say(t(`diagram.error.${result.reason}`));
      return;
    }
    say('');
    index = result.index;
    notes = await createNoteStore(result.index.targetNamespace, seq);
    if (seq !== loadSeq) return;
    d.exportMdBtn.disabled = false;
    d.exportHtmlBtn.disabled = false;
    buildViews();
    // Start the card on the element last looked at in another schema view, if this schema has it.
    const focused = result.index.decls.find(
      (x) => x.kind === 'element' && x.inMain && x.name === state.schemaFocus,
    );
    const first = focused ?? result.index.decls[0];
    if (first !== undefined) navigate({ tab: 'card', key: first.key });
    showTab('overview');
  };

  d.openBtn.addEventListener('click', () => {
    applySchemaRefLocale();
    say('');
    index = null;
    clearViews();
    d.exportMdBtn.disabled = true;
    d.exportHtmlBtn.disabled = true;
    activeTab = 'overview';
    showTab('overview');
    if (!d.dialog.open) d.dialog.showModal();
    d.tabButtons.get('overview')?.focus();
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
  d.exportMdBtn.addEventListener('click', () => exportReference('md'));
  d.exportHtmlBtn.addEventListener('click', () => exportReference('html'));
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    loadSeq += 1;
    d.openBtn.focus();
  });

  return { applySchemaRefLocale };
}
