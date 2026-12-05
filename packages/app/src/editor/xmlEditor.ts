import { setDiagnostics } from '@codemirror/lint';
import { openSearchPanel } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, placeholder } from '@codemirror/view';
import type { Diagnostic, XsdCompletionSchema } from '@xmlens/core';
import { isFileDataTransfer, pickFirstDroppedFile } from '../decodeXml';
import type { XmlSnippetDefinition } from '../snippets';
import {
  clampEditorOffset,
  classifyEditorUpdate,
  createBeforeInputReplaceSpec,
  createFormatTransactionSpec,
  createSnippetTransactionSpec,
  createXmlEditorAriaAttributes,
  createXmlEditorExtensions,
  createXmlLanguageExtension,
  evaluateFileDragEvent,
  hasNonEmptySelection,
  mapDiagnosticsToLint,
  shouldInterceptBeforeInput,
  type EditorUpdateClassification,
  type LocalizedDiagnosticFormatter,
} from './xmlEditorCore';

export interface XmlEditorSelectionOptions {
  readonly focus?: boolean;
  readonly scrollIntoView?: boolean;
}

export type XmlEditorState = EditorState;

/**
 * Thin editor abstraction keeping `packages/app/src/main.ts` decoupled from CodeMirror internals
 * and legacy `<textarea>` DOM APIs.
 */
export interface XmlEditor {
  getText(): string;
  setDocument(text: string): void;
  getState(): EditorState;
  setState(state: EditorState): void;
  /** `readOnly` states ignore edits and are not focusable for typing (Huge tier placeholder). */
  createEmptyState(initialText?: string, options?: { readonly readOnly?: boolean }): EditorState;
  replaceUndoable(formattedText: string): void;
  insertSnippetUndoable(snippet: XmlSnippetDefinition): void;
  headOffset(): number;
  setSelection(offset: number, options?: XmlEditorSelectionOptions): void;
  /** Selects `[from, to)`; the caret head sits at `from` so the start of the range is scrolled into view. */
  setSelectionRange(from: number, to: number, options?: XmlEditorSelectionOptions): void;
  focus(): void;
  isComposing(): boolean;
  setAriaLabel(label: string): void;
  setPlaceholder(text: string): void;
  setPhrases(phrases: Readonly<Record<string, string>>): void;
  /** Enables schema-driven element/attribute suggestions for the current tab (`null` disables). */
  setCompletionSchema(schema: XsdCompletionSchema | null): void;
  setDiagnostics(
    diagnostics: readonly Diagnostic[],
    formatMessageFn: LocalizedDiagnosticFormatter,
  ): void;
  openSearchPanel(): void;
  dispose(): void;
}

export interface MountXmlEditorOptions {
  readonly host: HTMLElement;
  readonly initialText?: string;
  readonly ariaLabel: string;
  readonly placeholderText: string;
  readonly initialPhrases: Readonly<Record<string, string>>;
  readonly onUpdate: (classification: EditorUpdateClassification) => void;
  readonly onCompositionEnd: () => void;
  readonly onFileDrop: (file: File | null) => void;
}

/**
 * Mounts CodeMirror 6 inside an open `ShadowRoot` attached to `options.host` (`ADR-0005` Option A)
 * with Constructable Stylesheets (`adoptedStyleSheets`) and file drag-and-drop interception before
 * CodeMirror's built-in file-insertion drop handler.
 */
export function mountXmlEditor(options: MountXmlEditorOptions): XmlEditor {
  const { host } = options;
  const shadowRoot = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const ariaLabelCompartment = new Compartment();
  const placeholderCompartment = new Compartment();
  const phrasesCompartment = new Compartment();
  const languageCompartment = new Compartment();

  let currentAriaLabel = options.ariaLabel;
  let currentPlaceholderText = options.placeholderText;
  let currentPhrases = options.initialPhrases;

  const setDragOverClass = (active: boolean): void => {
    host.classList.toggle('is-drag-over', active);
  };

  const domHandlersExtension = EditorView.domEventHandlers({
    dragenter(event) {
      const decision = evaluateFileDragEvent('dragenter', isFileDataTransfer(event.dataTransfer));
      if (!decision.intercept) {
        return false;
      }
      event.stopPropagation();
      setDragOverClass(decision.dragOver);
      return true;
    },
    dragover(event) {
      const decision = evaluateFileDragEvent('dragover', isFileDataTransfer(event.dataTransfer));
      if (!decision.intercept) {
        return false;
      }
      event.stopPropagation();
      if (event.dataTransfer && decision.dropEffect) {
        event.dataTransfer.dropEffect = decision.dropEffect;
      }
      setDragOverClass(decision.dragOver);
      return true;
    },
    drop(event) {
      const decision = evaluateFileDragEvent('drop', isFileDataTransfer(event.dataTransfer));
      if (!decision.intercept) {
        return false;
      }
      event.stopPropagation();
      setDragOverClass(decision.dragOver);
      options.onFileDrop(pickFirstDroppedFile(event.dataTransfer));
      return true;
    },
    compositionend() {
      options.onCompositionEnd();
      return false;
    },
    beforeinput(event, view) {
      if (
        typeof event.data !== 'string' ||
        !shouldInterceptBeforeInput({
          inputType: event.inputType,
          isComposing: event.isComposing,
          viewComposing: view.composing,
          hasNonEmptySelection: hasNonEmptySelection(view.state),
          data: event.data,
        })
      ) {
        return false;
      }
      event.preventDefault();
      view.dispatch(createBeforeInputReplaceSpec(view.state, event.data));
      return true;
    },
  });

  // Expose caret offset and doc length on `#cm-host` so E2E diagnostics can distinguish
  // `EditorState.doc` trailing newlines from extra `.cm-line` DOM nodes without leaking internals.
  const syncCaretDataset = (): void => {
    host.dataset.caretOffset = String(view.state.selection.main.head);
    host.dataset.docLength = String(view.state.doc.length);
  };

  const updateListenerExtension = EditorView.updateListener.of((update) => {
    const classification = classifyEditorUpdate(update);
    if (classification.docChanged || classification.selectionSet) {
      syncCaretDataset();
      options.onUpdate(classification);
    }
  });

  const buildState = (doc: string, readOnly = false): EditorState => {
    const extraExtensions: Extension[] = [domHandlersExtension, updateListenerExtension];
    if (readOnly) {
      extraExtensions.push(EditorState.readOnly.of(true), EditorView.editable.of(false));
    }
    return EditorState.create({
      doc,
      extensions: createXmlEditorExtensions({
        ariaLabel: currentAriaLabel,
        ariaLabelCompartment,
        placeholderText: currentPlaceholderText,
        placeholderCompartment,
        phrases: currentPhrases,
        phrasesCompartment,
        languageCompartment,
        extraExtensions,
      }),
    });
  };

  const view = new EditorView({
    parent: shadowRoot,
    root: shadowRoot,
    state: buildState(options.initialText ?? ''),
  });
  syncCaretDataset();

  // Fallback listeners on `.cm-host` handle drags over gutters/scroller outside `.cm-content`
  // while skipping events already intercepted by `EditorView.domEventHandlers`.
  const handleHostDragEnter = (event: DragEvent): void => {
    if (event.defaultPrevented) {
      return;
    }
    const decision = evaluateFileDragEvent('dragenter', isFileDataTransfer(event.dataTransfer));
    if (!decision.intercept) {
      return;
    }
    event.preventDefault();
    setDragOverClass(decision.dragOver);
  };

  const handleHostDragOver = (event: DragEvent): void => {
    if (event.defaultPrevented) {
      return;
    }
    const decision = evaluateFileDragEvent('dragover', isFileDataTransfer(event.dataTransfer));
    if (!decision.intercept) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer && decision.dropEffect) {
      event.dataTransfer.dropEffect = decision.dropEffect;
    }
    setDragOverClass(decision.dragOver);
  };

  const handleHostDragLeave = (event: DragEvent): void => {
    const related = event.relatedTarget as Node | null;
    if (related && (related === host || host.contains(related) || shadowRoot.contains(related))) {
      return;
    }
    setDragOverClass(false);
  };

  const handleHostDrop = (event: DragEvent): void => {
    if (event.defaultPrevented) {
      return;
    }
    setDragOverClass(false);
    const decision = evaluateFileDragEvent('drop', isFileDataTransfer(event.dataTransfer));
    if (!decision.intercept) {
      return;
    }
    event.preventDefault();
    options.onFileDrop(pickFirstDroppedFile(event.dataTransfer));
  };

  host.addEventListener('dragenter', handleHostDragEnter);
  host.addEventListener('dragover', handleHostDragOver);
  host.addEventListener('dragleave', handleHostDragLeave);
  host.addEventListener('drop', handleHostDrop);

  return {
    getText(): string {
      return view.state.doc.toString();
    },

    setDocument(text: string): void {
      view.setState(buildState(text));
      syncCaretDataset();
    },

    getState(): EditorState {
      return view.state;
    },

    setState(state: EditorState): void {
      view.setState(state);
      // Sync localized compartments onto restored tab states in case language changed while inactive.
      view.dispatch({
        effects: [
          ariaLabelCompartment.reconfigure(
            EditorView.contentAttributes.of(createXmlEditorAriaAttributes(currentAriaLabel)),
          ),
          placeholderCompartment.reconfigure(placeholder(currentPlaceholderText)),
          phrasesCompartment.reconfigure(EditorState.phrases.of(currentPhrases)),
        ],
      });
      syncCaretDataset();
    },

    createEmptyState(initialText = '', stateOptions): EditorState {
      return buildState(initialText, stateOptions?.readOnly === true);
    },

    replaceUndoable(formattedText: string): void {
      view.dispatch(createFormatTransactionSpec(view.state, formattedText));
    },

    insertSnippetUndoable(snippet: XmlSnippetDefinition): void {
      view.dispatch(createSnippetTransactionSpec(view.state, snippet));
      view.focus();
    },

    headOffset(): number {
      return view.state.selection.main.head;
    },

    setSelection(offset: number, selectionOptions?: XmlEditorSelectionOptions): void {
      const clamped = clampEditorOffset(offset, view.state.doc.length);
      if (selectionOptions?.focus) {
        view.focus();
      }
      view.dispatch({
        selection: { anchor: clamped },
        scrollIntoView: selectionOptions?.scrollIntoView ?? true,
      });
    },

    setSelectionRange(
      from: number,
      to: number,
      selectionOptions?: XmlEditorSelectionOptions,
    ): void {
      const docLength = view.state.doc.length;
      const head = clampEditorOffset(from, docLength);
      const anchor = clampEditorOffset(to, docLength);
      if (selectionOptions?.focus) {
        view.focus();
      }
      view.dispatch({
        selection: { anchor, head },
        scrollIntoView: selectionOptions?.scrollIntoView ?? true,
      });
    },

    focus(): void {
      view.focus();
    },

    isComposing(): boolean {
      return view.composing;
    },

    setAriaLabel(label: string): void {
      currentAriaLabel = label;
      view.dispatch({
        effects: ariaLabelCompartment.reconfigure(
          EditorView.contentAttributes.of(createXmlEditorAriaAttributes(label)),
        ),
      });
    },

    setPlaceholder(text: string): void {
      currentPlaceholderText = text;
      view.dispatch({
        effects: placeholderCompartment.reconfigure(placeholder(text)),
      });
    },

    setPhrases(phrases: Readonly<Record<string, string>>): void {
      currentPhrases = phrases;
      view.dispatch({
        effects: phrasesCompartment.reconfigure(EditorState.phrases.of(phrases)),
      });
    },

    setCompletionSchema(schema: XsdCompletionSchema | null): void {
      view.dispatch({
        effects: languageCompartment.reconfigure(createXmlLanguageExtension(schema)),
      });
    },

    setDiagnostics(
      diagnostics: readonly Diagnostic[],
      formatMessageFn: LocalizedDiagnosticFormatter,
    ): void {
      const lintDiagnostics = mapDiagnosticsToLint(
        diagnostics,
        view.state.doc.length,
        formatMessageFn,
      );
      view.dispatch(setDiagnostics(view.state, lintDiagnostics));
    },

    openSearchPanel(): void {
      openSearchPanel(view);
    },

    dispose(): void {
      host.removeEventListener('dragenter', handleHostDragEnter);
      host.removeEventListener('dragover', handleHostDragOver);
      host.removeEventListener('dragleave', handleHostDragLeave);
      host.removeEventListener('drop', handleHostDrop);
      view.destroy();
    },
  };
}
