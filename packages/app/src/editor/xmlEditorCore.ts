import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { autocompletion } from '@codemirror/autocomplete';
import { xml, type ElementSpec } from '@codemirror/lang-xml';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language';
import { linter, lintKeymap, type Diagnostic as LintDiagnostic } from '@codemirror/lint';
import { search, searchKeymap } from '@codemirror/search';
import {
  Annotation,
  Compartment,
  EditorState,
  type Extension,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { Diagnostic, MessageCatalog, XsdCompletionSchema } from '@xmlens/core';
import type { XmlSnippetDefinition } from '../snippets';

export type ProgrammaticDocChangeSource = 'format';

/**
 * Marks document-changing transactions originated by XMLens actions (e.g. Format) so the
 * `updateListener` distinguishes them from user edits/Undo/Redo without relying on `setState`.
 */
export const PROGRAMMATIC_DOC_CHANGE_ANNOTATION = Annotation.define<ProgrammaticDocChangeSource>();

export type LocalizedDiagnosticFormatter = (diag: Diagnostic) => string;

export interface EditorUpdateClassification {
  readonly docChanged: boolean;
  readonly userEdited: boolean;
  readonly selectionSet: boolean;
}

export type FileDragEventType = 'dragenter' | 'dragover' | 'drop';

export interface FileDragDecision {
  readonly intercept: boolean;
  readonly dragOver: boolean;
  readonly dropEffect?: 'copy';
  readonly triggerDrop: boolean;
}

/**
 * Clamps a UTF-16 editor offset safely into `[0, docLength]`.
 */
export function clampEditorOffset(offset: number, docLength: number): number {
  const safeMax = Number.isFinite(docLength) ? Math.max(0, Math.floor(docLength)) : 0;
  if (!Number.isFinite(offset)) {
    return 0;
  }
  return Math.min(Math.max(0, Math.floor(offset)), safeMax);
}

/**
 * Maps an `@xmlens/core` Diagnostic (UTF-16 offset in LF-normalized text) into a
 * `@codemirror/lint` Diagnostic clamped to `[0, docLength]`.
 */
export function diagnosticToLintDiagnostic(
  diag: Diagnostic,
  docLength: number,
  formatLocalizedMessage: LocalizedDiagnosticFormatter,
): LintDiagnostic {
  const rawOffset = diag.range?.offset ?? 0;
  const from = clampEditorOffset(rawOffset, docLength);
  const to = from < docLength ? Math.min(docLength, from + 1) : from;

  return {
    from,
    to,
    severity: diag.severity,
    message: formatLocalizedMessage(diag),
    source: diag.source,
  };
}

export function mapDiagnosticsToLint(
  diagnostics: readonly Diagnostic[],
  docLength: number,
  formatLocalizedMessage: LocalizedDiagnosticFormatter,
): LintDiagnostic[] {
  return diagnostics.map((diag) =>
    diagnosticToLintDiagnostic(diag, docLength, formatLocalizedMessage),
  );
}

/**
 * Builds an atomic, undoable CodeMirror transaction replacing the full document with formatted XML
 * and tagging it with `PROGRAMMATIC_DOC_CHANGE_ANNOTATION` so `documentEditState` transitions are
 * driven explicitly on worker completion rather than implicitly in `updateListener`.
 */
export function createFormatTransactionSpec(
  state: EditorState,
  formattedText: string,
): TransactionSpec {
  const clampedHead = clampEditorOffset(state.selection.main.head, formattedText.length);
  return {
    changes: {
      from: 0,
      to: state.doc.length,
      insert: formattedText,
    },
    selection: { anchor: clampedHead },
    annotations: [isolateHistory.of('full'), PROGRAMMATIC_DOC_CHANGE_ANNOTATION.of('format')],
    scrollIntoView: true,
  };
}

/**
 * Builds an isolated, single-step undoable user-edit transaction inserting an XML snippet at
 * the active selection and positioning the caret/placeholder selection inside the inserted text.
 */
export function createSnippetTransactionSpec(
  state: EditorState,
  snippet: XmlSnippetDefinition,
): TransactionSpec {
  const mainRange = state.selection.main;
  const replaceSpec = state.replaceSelection(snippet.text);
  const insertStart =
    state.selection.ranges.length === 1
      ? mainRange.from
      : state.changes(replaceSpec.changes).mapPos(mainRange.from, -1);

  return {
    ...replaceSpec,
    selection: {
      anchor: insertStart + snippet.selectionAnchor,
      head: insertStart + snippet.selectionHead,
    },
    annotations: isolateHistory.of('full'),
    userEvent: 'input',
    scrollIntoView: true,
  };
}

/**
 * Classifies a CodeMirror `ViewUpdate`-compatible snapshot to determine whether any transaction
 * represents a non-programmatic user edit (including Undo/Redo).
 */
export function classifyEditorUpdate(update: {
  readonly docChanged: boolean;
  readonly selectionSet: boolean;
  readonly transactions: readonly Transaction[];
}): EditorUpdateClassification {
  const userEdited = update.transactions.some(
    (tr) => tr.docChanged && tr.annotation(PROGRAMMATIC_DOC_CHANGE_ANNOTATION) === undefined,
  );
  return {
    docChanged: update.docChanged,
    userEdited,
    selectionSet: update.selectionSet,
  };
}

export interface BeforeInputInterceptionInput {
  readonly inputType: string;
  readonly isComposing: boolean;
  readonly viewComposing?: boolean;
  readonly hasNonEmptySelection: boolean;
  readonly data: unknown;
}

/**
 * Determines whether a `beforeinput` event should be intercepted so CodeMirror handles non-empty
 * selection replacement directly via a `state.replaceSelection` transaction instead of letting
 * the browser mutate `contenteditable` natively.
 */
export function shouldInterceptBeforeInput(input: BeforeInputInterceptionInput): boolean {
  return (
    input.inputType === 'insertText' &&
    !input.isComposing &&
    !(input.viewComposing ?? false) &&
    input.hasNonEmptySelection &&
    typeof input.data === 'string'
  );
}

/**
 * Returns true if any selection range in `state` is non-empty.
 */
export function hasNonEmptySelection(state: EditorState): boolean {
  return state.selection.ranges.some((range) => !range.empty);
}

/**
 * Builds a user-edited (`'input.type'`) CodeMirror transaction replacing the active selection(s)
 * without `PROGRAMMATIC_DOC_CHANGE_ANNOTATION` so worker checks and Undo grouping work normally.
 */
export function createBeforeInputReplaceSpec(state: EditorState, text: string): TransactionSpec {
  return {
    ...state.replaceSelection(text),
    userEvent: 'input.type',
    scrollIntoView: true,
  };
}

/**
 * Determines whether a drag-and-drop event on the editor must be intercepted before CodeMirror's
 * built-in `handlers.drop` (which otherwise reads dropped files via `FileReader` and inserts text).
 */
export function evaluateFileDragEvent(
  eventType: FileDragEventType,
  hasFiles: boolean,
): FileDragDecision {
  if (!hasFiles) {
    return {
      intercept: false,
      dragOver: false,
      triggerDrop: false,
    };
  }

  switch (eventType) {
    case 'dragenter':
      return {
        intercept: true,
        dragOver: true,
        triggerDrop: false,
      };
    case 'dragover':
      return {
        intercept: true,
        dragOver: true,
        dropEffect: 'copy',
        triggerDrop: false,
      };
    case 'drop':
      return {
        intercept: true,
        dragOver: false,
        triggerDrop: true,
      };
  }
}

/**
 * Extracts `(xml, offset)` in LF-normalized UTF-16 code units from an `EditorState`.
 */
export function extractXPathLookupInput(state: EditorState): {
  readonly xml: string;
  readonly offset: number;
} {
  return {
    xml: state.doc.toString(),
    offset: state.selection.main.head,
  };
}

export function createXmlEditorAriaAttributes(ariaLabel: string): Record<string, string> {
  return {
    'aria-label': ariaLabel,
    spellcheck: 'false',
    // Explicit tab stop so axe `scrollable-region-focusable` recognizes keyboard access to the
    // scrollable `.cm-scroller` once the document is taller than the viewport.
    tabindex: '0',
  };
}

export const CODE_MIRROR_PHRASE_KEYS = {
  'Control character': 'cm.controlCharacter',
  close: 'cm.close',
  Find: 'cm.find',
  Replace: 'cm.replace',
  next: 'cm.next',
  previous: 'cm.previous',
  all: 'cm.all',
  'match case': 'cm.matchCase',
  regexp: 'cm.regexp',
  'by word': 'cm.byWord',
  replace: 'cm.replaceAction',
  'replace all': 'cm.replaceAll',
  'Go to line': 'cm.goToLine',
  go: 'cm.go',
  'replaced match on line $': 'cm.replacedMatchOnLine',
  'replaced $ matches': 'cm.replacedMatches',
  'current match': 'cm.currentMatch',
  'on line': 'cm.onLine',
  Diagnostics: 'cm.diagnostics',
  'No diagnostics': 'cm.noDiagnostics',
  'Folded lines': 'cm.foldedLines',
  'Unfolded lines': 'cm.unfoldedLines',
  to: 'cm.to',
  'folded code': 'cm.foldedCode',
  unfold: 'cm.unfold',
  'Fold line': 'cm.foldLine',
  'Unfold line': 'cm.unfoldLine',
  'Selection deleted': 'cm.selectionDeleted',
} as const satisfies Readonly<Record<string, string>>;

/**
 * Resolves all built-in CodeMirror UI phrase overrides from a localized `MessageCatalog`.
 */
export function buildCodeMirrorPhrases(
  catalog: MessageCatalog,
  fallbackCatalog?: MessageCatalog,
): Readonly<Record<string, string>> {
  const phrases: Record<string, string> = {};
  for (const [cmKey, messageKey] of Object.entries(CODE_MIRROR_PHRASE_KEYS)) {
    const localized = catalog[messageKey];
    if (typeof localized === 'string' && localized.length > 0) {
      phrases[cmKey] = localized;
      continue;
    }
    const fallback = fallbackCatalog?.[messageKey];
    phrases[cmKey] = typeof fallback === 'string' && fallback.length > 0 ? fallback : cmKey;
  }
  return phrases;
}

export const xmlEditorHighlightStyle = HighlightStyle.define([
  { tag: tags.tagName, color: 'var(--cm-tag)', fontWeight: '600' },
  { tag: tags.angleBracket, color: 'var(--text-secondary)' },
  { tag: tags.attributeName, color: 'var(--cm-attr)' },
  { tag: tags.attributeValue, color: 'var(--cm-string)' },
  { tag: tags.string, color: 'var(--cm-string)' },
  { tag: tags.comment, color: 'var(--cm-comment)', fontStyle: 'italic' },
  { tag: tags.processingInstruction, color: 'var(--cm-keyword)' },
  { tag: tags.meta, color: 'var(--cm-keyword)' },
  { tag: tags.invalid, color: 'var(--error-text)', textDecoration: 'underline wavy' },
]);

export const xmlEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    flex: '1 1 auto',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    lineHeight: '1.45',
  },
  '&.cm-focused': {
    outline: '2px solid var(--focus-ring)',
    outlineOffset: '-2px',
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'var(--font-mono)',
  },
  '.cm-content': {
    padding: '6px 0',
  },
  '.cm-placeholder': {
    color: 'var(--text-secondary)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--cm-gutter-bg)',
    color: 'var(--cm-gutter-fg)',
    borderRight: '1px solid var(--border-subtle)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--cm-active-line)',
  },
  '.cm-matchingBracket, .cm-nonmatchingBracket': {
    backgroundColor: 'var(--cm-match-bg)',
    outline: '1px solid var(--focus-ring)',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection-bg)',
  },
  '.cm-panels': {
    backgroundColor: 'var(--bg-pane-header)',
    color: 'var(--text-primary)',
    borderColor: 'var(--border-color)',
  },
  '.cm-panels-top': {
    borderBottom: '1px solid var(--border-color)',
  },
  '.cm-panels-bottom': {
    borderTop: '1px solid var(--border-color)',
  },
  '.cm-button': {
    backgroundColor: 'var(--bg-control)',
    backgroundImage: 'none',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-color)',
    borderRadius: '2px',
    fontSize: '12px',
    lineHeight: '1.3',
    minHeight: '24px',
    minWidth: '24px',
    padding: '3px 8px',
  },
  '.cm-button:hover': {
    backgroundColor: 'var(--bg-control-hover)',
  },
  '.cm-button:active': {
    backgroundColor: 'var(--bg-control-hover)',
    backgroundImage: 'none',
  },
  '.cm-button:focus-visible, .cm-textfield:focus-visible, .cm-panel.cm-search [name=close]:focus-visible':
    {
      outline: '2px solid var(--focus-ring)',
      outlineOffset: '1px',
    },
  '.cm-textfield': {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-color)',
    borderRadius: '2px',
    fontSize: '12px',
    lineHeight: '1.3',
    minHeight: '24px',
    padding: '2px 6px',
  },
  '.cm-textfield::placeholder': {
    color: 'var(--text-secondary)',
    opacity: '1',
  },
  '.cm-panel.cm-search': {
    paddingRight: '32px',
  },
  '.cm-panel.cm-search label': {
    fontSize: '12px',
    minHeight: '24px',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
  },
  '.cm-panel.cm-search [name=close]': {
    color: 'var(--text-primary)',
    minWidth: '24px',
    minHeight: '24px',
    padding: '2px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
  '.cm-panel.cm-panel-lint ul [aria-selected]': {
    backgroundColor: 'var(--selection-bg)',
    color: 'var(--text-primary)',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-color)',
  },
  '@media (prefers-reduced-motion: reduce)': {
    '.cm-cursor': {
      animation: 'none !important',
    },
  },
});

/**
 * Language support for the editor. With a schema the editor also offers element and attribute
 * suggestions (opt-in so plain typing and Enter behave exactly as without a schema).
 */
export function createXmlLanguageExtension(schema: XsdCompletionSchema | null): Extension {
  if (schema === null) {
    return xml({ autoCloseTags: false });
  }
  const roots = new Set(schema.roots);
  const elements: ElementSpec[] = schema.elements.map((e) => ({
    name: e.name,
    children: [...e.children],
    attributes: e.attributes.map((a) => ({
      name: a.name,
      ...(a.values !== undefined ? { values: [...a.values] } : {}),
    })),
    ...(roots.has(e.name) ? { top: true } : {}),
  }));
  return [autocompletion(), xml({ autoCloseTags: false, elements })];
}

export interface XmlEditorExtensionOptions {
  readonly ariaLabel: string;
  readonly ariaLabelCompartment: Compartment;
  readonly placeholderText: string;
  readonly placeholderCompartment: Compartment;
  readonly phrases: Readonly<Record<string, string>>;
  readonly phrasesCompartment: Compartment;
  readonly languageCompartment: Compartment;
  readonly extraExtensions?: readonly Extension[];
}

/**
 * Creates the production CodeMirror 6 extension bundle for Option A (`ShadowRoot` +
 * `adoptedStyleSheets`). Intentionally omits `EditorView.cspNonce`, `indentWithTab` (so `Tab` /
 * `Shift+Tab` move keyboard focus out of the editor cleanly), and `autoCloseTags` (so typed
 * XML characters remain deterministic without duplicating explicit closing tags).
 */
export function createXmlEditorExtensions(options: XmlEditorExtensionOptions): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    EditorState.allowMultipleSelections.of(true),
    bracketMatching(),
    syntaxHighlighting(xmlEditorHighlightStyle),
    xmlEditorTheme,
    options.languageCompartment.of(createXmlLanguageExtension(null)),
    linter(null),
    search({ top: true }),
    keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap, ...lintKeymap]),
    options.ariaLabelCompartment.of(
      EditorView.contentAttributes.of(createXmlEditorAriaAttributes(options.ariaLabel)),
    ),
    options.placeholderCompartment.of(placeholder(options.placeholderText)),
    options.phrasesCompartment.of(EditorState.phrases.of(options.phrases)),
    ...(options.extraExtensions ?? []),
  ];
}
