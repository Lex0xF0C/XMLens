import {
  mergeNotes,
  parseNoteSet,
  removeNote,
  serializeNoteSet,
  upsertNote,
  type NoteMark,
  type VersionDiffStatus,
  type InstanceUsage,
  type MatrixCell,
  type XsdDecl,
  type XsdIndex,
  type XsdNote,
  type XsdObservations,
} from '@xmlens/core';
import { createEl } from '../dom';
import type { MatrixRequest } from '../../xsd/validationMatrix';
import type { AppContext } from '../context';

/** Browser-local persistence of review notes, keyed by the schema's target namespace. */
export class NoteStore {
  private notes: XsdNote[] = [];
  private readonly storageKey: string;
  private readonly listeners = new Set<() => void>();

  /**
   * Notes live in browser storage (per target namespace), or, when `sink` is given, in a Project
   * file: `initial` holds what was read from it and `sink` writes the JSON back.
   */
  constructor(
    readonly namespace: string,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null,
    initial?: readonly XsdNote[],
    private readonly sink?: (json: string) => void,
  ) {
    this.storageKey = `xmlens.schemaNotes.v1:${namespace === '' ? '(none)' : namespace}`;
    if (initial !== undefined) {
      this.notes = [...initial];
      return;
    }
    try {
      const raw = this.storage?.getItem(this.storageKey) ?? null;
      this.notes = raw === null ? [] : [...(parseNoteSet(raw)?.notes ?? [])];
    } catch {
      this.notes = [];
    }
  }

  list(): readonly XsdNote[] {
    return this.notes;
  }

  get(key: string): XsdNote | undefined {
    return this.notes.find((n) => n.key === key);
  }

  set(key: string, mark: NoteMark, text: string): void {
    this.notes = upsertNote(this.notes, { key, mark, text, updated: new Date().toISOString() });
    this.commit();
  }

  remove(key: string): void {
    this.notes = removeNote(this.notes, key);
    this.commit();
  }

  merge(incoming: readonly XsdNote[]): void {
    this.notes = mergeNotes(this.notes, incoming);
    this.commit();
  }

  toJson(): string {
    return serializeNoteSet({ version: 1, namespace: this.namespace, notes: this.notes });
  }

  subscribe(listener: () => void): void {
    this.listeners.add(listener);
  }

  private commit(): void {
    if (this.sink !== undefined) {
      this.sink(this.toJson());
    } else {
      try {
        this.storage?.setItem(this.storageKey, this.toJson());
      } catch {
        // Storage may be unavailable or full; notes then live only for this session.
      }
    }
    for (const l of this.listeners) l();
  }
}

/** Everything a schema reference view needs from the dialog. */
export interface RefEnv {
  readonly t: AppContext['t'];
  readonly index: XsdIndex;
  readonly observations: () => XsdObservations;
  readonly notes: NoteStore;
  readonly openDecl: (key: string) => void;
  readonly openName: (name: string) => void;
  /** Opens the compare tab with this declaration as side A. */
  readonly openCompare: (key: string) => void;
  /** Opens the relations tab centred on a declaration key or an element name. */
  readonly openRelations: (id: string) => void;
  /** Opens the layer map, optionally with an element name selected. */
  readonly openLayers: (name?: string) => void;
  /** Opens the content model playground on a global element or complex type. */
  readonly openPlay: (key: string) => void;
  /** Shows another tab of the dialog by its id (for example `reach`). */
  readonly openTab: (id: string) => void;
  /** Structure scanned from instance documents in the "In documents" tab (shared, mutable). */
  readonly usage: { current?: InstanceUsage; texts?: string[] };
  /** Texts of the include/import closure the index was built with (Project schemas). */
  readonly additionalSchemas: () => readonly string[];
  /** Declarations that differ from the version compared in the "Versions" tab (shared, mutable). */
  readonly changed: { status: Map<string, VersionDiffStatus>; label: string };
  /** Closes the dialog and moves the editor caret to the declaration (main document only). */
  readonly jumpTo: (decl: XsdDecl) => void;
  /** Text of the schema in the active tab (the main document the index was built from). */
  readonly schemaText: () => string;
  /** Closes the dialog and moves the editor caret to a character offset of the main document. */
  readonly jumpToOffset: (offset: number) => void;
  /** Display name for a declaration or element-name key. */
  readonly describeKey: (key: string) => string;
  readonly download: (text: string, fileName: string, mime: string) => void;
  readonly openInTab: (text: string, fileName: string) => void;
  readonly say: (text: string) => void;
  /** Localized description of where notes are stored (this browser, or a Project file). */
  readonly notesLocation: string;
  readonly requestImport: () => Promise<string | undefined>;
  /** Paths of `.xsd` files in the current Project, for choosing an earlier version. */
  readonly listProjectSchemas: () => Promise<string[]>;
  /** Text of a Project schema and its include/import closure. */
  /** Paths of XML files in the current Project (candidate instance documents). */
  readonly listProjectInstances: () => Promise<string[]>;
  readonly loadProjectText: (path: string) => Promise<string | undefined>;
  /** Includes/imports of the active tab's Project schema that could not be loaded. */
  readonly unresolvedImports: () => Promise<
    { ref: string; from: string; kind: string; reason: string }[]
  >;
  /** Validates instances against several schemas (shared XSD worker), cells as [instance][schema]. */
  readonly runMatrix: (req: MatrixRequest) => Promise<MatrixCell[][]>;
  readonly cancelMatrix: () => void;
  readonly loadProjectSchema: (
    path: string,
  ) => Promise<{ text: string; additional: string[] } | undefined>;
}

export interface RefView {
  readonly el: HTMLElement;
  /** Re-renders from the current state (called when the tab is shown or notes change). */
  refresh(): void;
  /** Optional: select the item for `key` (declaration key or element name). */
  select?(key: string): void;
}

export const ELEMENT_NAME_PREFIX = 'elementName:';

export function linkButton(text: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = createEl('button', {
    className: 'ref-link',
    text,
    attrs: { type: 'button', ...(title !== undefined ? { title } : {}) },
  });
  b.addEventListener('click', onClick);
  return b;
}

export function textButton(text: string, onClick: () => void, id?: string): HTMLButtonElement {
  const b = createEl('button', {
    className: 'tb-btn',
    text,
    attrs: { type: 'button', ...(id !== undefined ? { id } : {}) },
  });
  b.addEventListener('click', onClick);
  return b;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  return createEl(tag, {
    ...(className !== undefined ? { className } : {}),
    ...(text !== undefined ? { text } : {}),
  });
}

/** Link to a declaration, or plain text when `key` is not in the index. */
export function declLink(env: RefEnv, key: string | undefined, label: string): Node {
  return key !== undefined && env.index.byKey.has(key)
    ? linkButton(label, () => env.openDecl(key))
    : document.createTextNode(label);
}

export function tableOf(
  headers: readonly string[],
  label: string,
): {
  table: HTMLTableElement;
  body: HTMLTableSectionElement;
} {
  const table = createEl('table', { className: 'ref-table', attrs: { 'aria-label': label } });
  const thead = createEl('thead');
  const tr = createEl('tr');
  for (const h of headers) tr.appendChild(createEl('th', { text: h, attrs: { scope: 'col' } }));
  thead.appendChild(tr);
  const body = createEl('tbody');
  table.append(thead, body);
  return { table, body };
}

export function row(...cells: (string | Node)[]): HTMLTableRowElement {
  const tr = createEl('tr');
  for (const c of cells) {
    const td = createEl('td');
    td.append(c);
    tr.appendChild(td);
  }
  return tr;
}

/** A small mark + memo editor for one key; saving or deleting calls `onChange`. */
export function noteEditor(env: RefEnv, key: string, onChange: () => void): HTMLElement {
  const { t } = env;
  const wrap = createEl('details', { className: 'ref-note' });
  const existing = env.notes.get(key);
  wrap.open = existing !== undefined;
  const summary = createEl('summary', {
    text:
      existing === undefined
        ? t('ref.note.add')
        : t('ref.note.existing', { mark: t(`ref.mark.${existing.mark}`) }),
  });
  const markId = `ref-note-mark-${Math.random().toString(36).slice(2, 8)}`;
  const textId = `ref-note-text-${Math.random().toString(36).slice(2, 8)}`;
  const markLabel = createEl('label', { text: t('ref.note.mark'), attrs: { for: markId } });
  const mark = createEl('select', { className: 'tb-select', attrs: { id: markId } });
  for (const m of ['improve', 'inconsistent', 'question', 'confirm', 'ok'] as const) {
    mark.appendChild(createEl('option', { text: t(`ref.mark.${m}`), attrs: { value: m } }));
  }
  mark.value = existing?.mark ?? 'improve';
  const textLabel = createEl('label', { text: t('ref.note.text'), attrs: { for: textId } });
  const text = createEl('textarea', { attrs: { id: textId, rows: '3' } });
  text.value = existing?.text ?? '';
  const save = textButton(t('ref.note.save'), () => {
    env.notes.set(key, mark.value as NoteMark, text.value);
    onChange();
  });
  const del = textButton(t('ref.note.delete'), () => {
    env.notes.remove(key);
    onChange();
  });
  del.disabled = existing === undefined;
  const actions = createEl('div', { className: 'ref-actions' });
  actions.append(save, del);
  wrap.append(summary, markLabel, mark, textLabel, text, actions);
  return wrap;
}

export function firstLine(text: string | undefined, max = 90): string {
  if (text === undefined) return '';
  const line = text.split('\n')[0] ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
