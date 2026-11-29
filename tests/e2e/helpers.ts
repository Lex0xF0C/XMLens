import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import enCatalog from '../../locales/en.json' with { type: 'json' };
import jaCatalog from '../../locales/ja.json' with { type: 'json' };

export type LocaleCode = 'en' | 'ja';
export type MessageKey = keyof typeof enCatalog;

const CATALOGS: Readonly<Record<LocaleCode, Readonly<Record<string, string>>>> = {
  en: enCatalog,
  ja: jaCatalog,
};

export function t(
  locale: LocaleCode,
  key: MessageKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  const template = CATALOGS[locale][key] ?? enCatalog[key];
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const val = params[name];
    return val !== undefined ? String(val) : `{${name}}`;
  });
}

export interface RecordedCspViolation {
  readonly violatedDirective: string;
  readonly effectiveDirective: string;
  readonly blockedURI: string;
  readonly sourceFile: string;
  readonly lineNumber: number;
}

export interface StyleAttrWriteRecord {
  readonly kind: 'cssText' | 'setAttribute';
  readonly value: string;
  readonly targetSummary: string;
  readonly stack: string;
}

export interface InputEventRecord {
  readonly phase: 'beforeinput' | 'input';
  readonly inputType: string;
  readonly dataLength: number | null;
  readonly isComposing: boolean;
  readonly docLength: string | null;
}

export interface StyleMutationRecord {
  readonly kind: 'style-attribute' | 'added-node-with-style';
  readonly targetSummary: string;
  readonly attributeName: string | null;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly lastInputSummary: InputEventRecord | null;
}

declare global {
  interface Window {
    __xmlensCspViolations?: RecordedCspViolation[];
    __xmlensStyleAttrWrites?: StyleAttrWriteRecord[];
    __xmlensStyleMutations?: StyleMutationRecord[];
    __xmlensInputEvents?: InputEventRecord[];
    __xmlensStyleAttrHooked?: boolean;
  }
}

export interface DiagnosticsCollectors {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly disallowedRequests: string[];
  readonly readCspViolations: () => Promise<RecordedCspViolation[]>;
  readonly readStyleAttrWrites: () => Promise<StyleAttrWriteRecord[]>;
  readonly readStyleMutations: () => Promise<StyleMutationRecord[]>;
  readonly readInputEvents: () => Promise<InputEventRecord[]>;
}

const EXPECTED_ORIGIN = 'http://127.0.0.1:3000';

function isAllowedRequestUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return true;
  }
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' && parsed.origin === EXPECTED_ORIGIN;
  } catch {
    return false;
  }
}

export async function attachDiagnosticsCollectors(page: Page): Promise<DiagnosticsCollectors> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const disallowedRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (!isAllowedRequestUrl(url)) {
      disallowedRequests.push(url);
    }
  });

  await page.addInitScript(() => {
    window.__xmlensCspViolations = [];
    window.__xmlensStyleAttrWrites = [];
    window.__xmlensStyleMutations = [];
    window.__xmlensInputEvents = [];
    document.addEventListener(
      'securitypolicyviolation',
      (event) => {
        window.__xmlensCspViolations?.push({
          violatedDirective: event.violatedDirective,
          effectiveDirective: event.effectiveDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          lineNumber: event.lineNumber,
        });
      },
      true,
    );

    if (window.__xmlensStyleAttrHooked) {
      return;
    }
    window.__xmlensStyleAttrHooked = true;

    const MAX_STYLE_ATTR_RECORDS = 50;
    const MAX_MUTATION_RECORDS = 50;
    const MAX_INPUT_RECORDS = 150;
    let lastInputSummary: InputEventRecord | null = null;

    const recordWrite = (entry: StyleAttrWriteRecord): void => {
      const list = window.__xmlensStyleAttrWrites;
      if (list && list.length < MAX_STYLE_ATTR_RECORDS) {
        list.push(entry);
      }
    };

    const recordMutation = (entry: StyleMutationRecord): void => {
      const list = window.__xmlensStyleMutations;
      if (list && list.length < MAX_MUTATION_RECORDS) {
        list.push(entry);
      }
    };

    const recordInputEvent = (phase: 'beforeinput' | 'input', event: Event): void => {
      const inputEvt = event instanceof InputEvent ? event : null;
      const host = document.getElementById('cm-host');
      const entry: InputEventRecord = {
        phase,
        inputType: inputEvt ? inputEvt.inputType : '',
        dataLength: inputEvt && typeof inputEvt.data === 'string' ? inputEvt.data.length : null,
        isComposing: inputEvt ? inputEvt.isComposing : false,
        docLength: host?.getAttribute('data-doc-length') ?? null,
      };
      lastInputSummary = entry;
      const list = window.__xmlensInputEvents;
      if (list) {
        if (list.length >= MAX_INPUT_RECORDS) {
          list.shift();
        }
        list.push(entry);
      }
    };

    document.addEventListener(
      'beforeinput',
      (event) => recordInputEvent('beforeinput', event),
      true,
    );
    document.addEventListener('input', (event) => recordInputEvent('input', event), true);

    const describeElementChain = (el: Element): string => {
      const parts: string[] = [];
      let current: Node | null = el;
      for (let depth = 0; current && depth < 6; depth++) {
        if (current instanceof Element) {
          const idPart = current.id ? `#${current.id}` : '';
          const classPart =
            typeof current.className === 'string' && current.className.trim().length > 0
              ? `.${current.className.trim().split(/\s+/).slice(0, 3).join('.')}`
              : '';
          parts.push(`${current.tagName.toLowerCase()}${idPart}${classPart}`);
          current = current.parentNode;
        } else if (current instanceof ShadowRoot) {
          parts.push('::shadow-root');
          current = current.host;
        } else {
          break;
        }
      }
      return parts.join(' < ');
    };

    const mutationObserverInit: MutationObserverInit = {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style'],
      attributeOldValue: true,
    };

    const styleObserver = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          const isEl = target instanceof Element;
          recordMutation({
            kind: 'style-attribute',
            targetSummary: isEl ? describeElementChain(target) : target.nodeName,
            attributeName: record.attributeName,
            oldValue: record.oldValue,
            newValue: isEl ? target.getAttribute('style') : null,
            lastInputSummary,
          });
        } else if (record.type === 'childList') {
          for (const node of Array.from(record.addedNodes)) {
            if (node instanceof Element) {
              const html = node.outerHTML;
              if (
                node.hasAttribute('style') ||
                node.querySelector('[style]') !== null ||
                html.includes('style=')
              ) {
                recordMutation({
                  kind: 'added-node-with-style',
                  targetSummary: describeElementChain(node),
                  attributeName: 'style',
                  oldValue: null,
                  newValue: html.slice(0, 500),
                  lastInputSummary,
                });
              }
            }
          }
        }
      }
    });

    try {
      styleObserver.observe(document, mutationObserverInit);
    } catch {
      // Ignore if observer setup fails in non-standard contexts.
    }

    const originalAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function attachShadowWithObserver(
      this: Element,
      init: ShadowRootInit,
    ): ShadowRoot {
      const shadow = originalAttachShadow.call(this, init);
      try {
        styleObserver.observe(shadow, mutationObserverInit);
      } catch {
        // Ignore if shadow observation fails.
      }
      return shadow;
    };

    const cssTextDescriptor = Object.getOwnPropertyDescriptor(
      CSSStyleDeclaration.prototype,
      'cssText',
    );
    if (cssTextDescriptor?.set) {
      const originalSetCssText = cssTextDescriptor.set;
      Object.defineProperty(CSSStyleDeclaration.prototype, 'cssText', {
        configurable: cssTextDescriptor.configurable ?? true,
        enumerable: cssTextDescriptor.enumerable ?? true,
        ...(cssTextDescriptor.get !== undefined ? { get: cssTextDescriptor.get } : {}),
        set(this: CSSStyleDeclaration, value: string) {
          const stack = new Error().stack ?? '(no stack)';
          recordWrite({
            kind: 'cssText',
            value: String(value),
            targetSummary: 'CSSStyleDeclaration.cssText',
            stack,
          });
          originalSetCssText.call(this, value);
        },
      });
    }

    const originalSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function setAttributeWithStyleTrace(
      this: Element,
      name: string,
      value: string,
    ): void {
      if (typeof name === 'string' && name.toLowerCase() === 'style') {
        const stack = new Error().stack ?? '(no stack)';
        recordWrite({
          kind: 'setAttribute',
          value: String(value),
          targetSummary: describeElementChain(this),
          stack,
        });
      }
      originalSetAttribute.call(this, name, value);
    };
  });

  return {
    consoleErrors,
    pageErrors,
    disallowedRequests,
    readCspViolations: () => page.evaluate(() => window.__xmlensCspViolations ?? []),
    readStyleAttrWrites: () => page.evaluate(() => window.__xmlensStyleAttrWrites ?? []),
    readStyleMutations: () => page.evaluate(() => window.__xmlensStyleMutations ?? []),
    readInputEvents: () => page.evaluate(() => window.__xmlensInputEvents ?? []),
  };
}

export async function assertCleanPage(collectors: DiagnosticsCollectors): Promise<void> {
  const cspViolations = await collectors.readCspViolations();
  if (cspViolations.length > 0) {
    const [styleAttrWrites, styleMutations, inputEvents] = await Promise.all([
      collectors.readStyleAttrWrites(),
      collectors.readStyleMutations(),
      collectors.readInputEvents(),
    ]);
    const detailMessage = [
      `CSP violations (${cspViolations.length}): ${JSON.stringify(cspViolations, null, 2)}`,
      `Recorded style-attr/cssText writes (${styleAttrWrites.length}): ${JSON.stringify(styleAttrWrites, null, 2)}`,
      `Recorded style mutations (${styleMutations.length}): ${JSON.stringify(styleMutations, null, 2)}`,
      `Recorded input events (${inputEvents.length}): ${JSON.stringify(inputEvents, null, 2)}`,
    ].join('\n');
    expect(cspViolations, detailMessage).toEqual([]);
  }
  expect(collectors.consoleErrors).toEqual([]);
  expect(collectors.pageErrors).toEqual([]);
  expect(collectors.disallowedRequests).toEqual([]);
}

type AxeViolations = Awaited<ReturnType<AxeBuilder['analyze']>>['violations'];

export function formatAxeViolationSummary(violations: AxeViolations): string {
  if (violations.length === 0) {
    return '';
  }
  const totalNodes = violations.reduce((sum, violation) => sum + violation.nodes.length, 0);
  const lines = violations.map((violation) => {
    const sampleTargets = violation.nodes
      .slice(0, 5)
      .map((node) => node.target.join(' '))
      .join(', ');
    const extraCount = violation.nodes.length - 5;
    const suffix = extraCount > 0 ? ` (+${extraCount} more)` : '';
    return `- [${violation.impact ?? 'unknown'}] ${violation.id} (${violation.nodes.length} node(s)): ${sampleTargets}${suffix}`;
  });
  return `Axe violations (${violations.length} rule(s), ${totalNodes} node(s)):\n${lines.join('\n')}`;
}

export async function expectNoAxeViolations(page: Page, contextLabel?: string): Promise<void> {
  let results: Awaited<ReturnType<AxeBuilder['analyze']>>;
  try {
    results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
  } catch (err: unknown) {
    const origMessage = err instanceof Error ? err.message : String(err);
    const prefix = contextLabel ? `[axe:${contextLabel}] ` : '[axe] ';
    throw new Error(`${prefix}AxeBuilder.analyze() failed: ${origMessage}`, { cause: err });
  }
  const summary = formatAxeViolationSummary(results.violations);
  const message = contextLabel && summary ? `[${contextLabel}]\n${summary}` : summary;
  expect(results.violations, message).toEqual([]);
}

export interface PlatformShortcuts {
  readonly mod: 'Meta' | 'Control';
  readonly undo: string;
  readonly redo: string;
  readonly search: string;
}

export async function detectPlatformShortcuts(page: Page): Promise<PlatformShortcuts> {
  const isMac = await page.evaluate(() => /Mac|iPod|iPhone|iPad/.test(navigator.platform));
  const mod = isMac ? 'Meta' : 'Control';
  return {
    mod,
    undo: `${mod}+z`,
    redo: isMac ? 'Meta+Shift+z' : 'Control+y',
    search: `${mod}+f`,
  };
}

export async function readEditorLines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const host = document.getElementById('cm-host');
    const shadow = host?.shadowRoot;
    if (!shadow) {
      return [];
    }
    return Array.from(shadow.querySelectorAll('.cm-line')).map((el) => el.textContent ?? '');
  });
}

export async function readEditorText(page: Page): Promise<string> {
  const lines = await readEditorLines(page);
  return lines.join('\n');
}

export interface ShadowEditorDomState {
  readonly hasShadow: boolean;
  readonly styleElementCount: number;
  readonly adoptedSheetCount: number;
  readonly editorAriaLabel: string | null;
  readonly editorAriaPlaceholder: string | null;
  readonly activeInsideContent: boolean;
  readonly activeControlName: string | null;
  readonly caretOffset: number;
  readonly docLength: number;
}

export async function readShadowEditorDomState(page: Page): Promise<ShadowEditorDomState> {
  return page.evaluate(() => {
    const host = document.getElementById('cm-host');
    const shadow = host?.shadowRoot ?? null;
    const content = shadow?.querySelector('.cm-content') ?? null;
    const active = shadow?.activeElement ?? null;
    const rawCaret = host?.getAttribute('data-caret-offset');
    const parsedCaret = rawCaret !== null && rawCaret !== undefined ? Number(rawCaret) : -1;
    const rawDocLength = host?.getAttribute('data-doc-length');
    const parsedDocLength =
      rawDocLength !== null && rawDocLength !== undefined ? Number(rawDocLength) : -1;
    return {
      hasShadow: shadow !== null,
      styleElementCount: shadow ? shadow.querySelectorAll('style').length : -1,
      adoptedSheetCount: shadow ? shadow.adoptedStyleSheets.length : -1,
      editorAriaLabel: content?.getAttribute('aria-label') ?? null,
      editorAriaPlaceholder: content?.getAttribute('aria-placeholder') ?? null,
      activeInsideContent: Boolean(active?.classList.contains('cm-content')),
      activeControlName: active?.getAttribute('name') ?? null,
      caretOffset: Number.isFinite(parsedCaret) ? parsedCaret : -1,
      docLength: Number.isFinite(parsedDocLength) ? parsedDocLength : -1,
    };
  });
}

export async function readEditorCaretOffset(page: Page): Promise<number> {
  const state = await readShadowEditorDomState(page);
  return state.caretOffset;
}

export interface EditorDebugSnapshot {
  readonly lines: string[];
  readonly lineOuterHtmls: string[];
  readonly caretOffset: number;
  readonly docLength: number;
}

export async function readEditorDebugSnapshot(page: Page): Promise<EditorDebugSnapshot> {
  return page.evaluate(() => {
    const host = document.getElementById('cm-host');
    const shadow = host?.shadowRoot ?? null;
    const lineEls = shadow ? Array.from(shadow.querySelectorAll('.cm-line')) : [];
    const rawCaret = host?.getAttribute('data-caret-offset');
    const parsedCaret = rawCaret !== null && rawCaret !== undefined ? Number(rawCaret) : -1;
    const rawDocLength = host?.getAttribute('data-doc-length');
    const parsedDocLength =
      rawDocLength !== null && rawDocLength !== undefined ? Number(rawDocLength) : -1;
    return {
      lines: lineEls.map((el) => el.textContent ?? ''),
      lineOuterHtmls: lineEls.map((el) => el.outerHTML),
      caretOffset: Number.isFinite(parsedCaret) ? parsedCaret : -1,
      docLength: Number.isFinite(parsedDocLength) ? parsedDocLength : -1,
    };
  });
}

export function encodeUtf8Bytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

export function encodeUtf8BomBytes(text: string): number[] {
  return [0xef, 0xbb, 0xbf, ...encodeUtf8Bytes(text)];
}

export function encodeUtf16LeBomBytes(text: string): number[] {
  const bytes: number[] = [0xff, 0xfe];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    bytes.push(unit & 0xff, (unit >> 8) & 0xff);
  }
  return bytes;
}

type SetInputFileObject = Extract<
  Parameters<Locator['setInputFiles']>[0],
  { readonly name: string }
>;

export function buildInputFilePayload(
  name: string,
  bytes: readonly number[],
  mimeType = 'application/xml',
): SetInputFileObject {
  const globalWithBuffer = globalThis as unknown as {
    readonly Buffer?: { from(data: readonly number[]): SetInputFileObject['buffer'] };
  };
  if (!globalWithBuffer.Buffer) {
    throw new Error('Node Buffer global is unavailable in Playwright runner.');
  }
  return {
    name,
    mimeType,
    buffer: globalWithBuffer.Buffer.from(bytes),
  };
}

/**
 * Encodes `<?xml version="1.0" encoding="Shift_JIS"?>\n<root>あい</root>` without relying on a
 * runtime Shift_JIS encoder.
 */
export function buildShiftJisSampleBytes(): number[] {
  const header = encodeUtf8Bytes('<?xml version="1.0" encoding="Shift_JIS"?>\n<root>');
  const footer = encodeUtf8Bytes('</root>');
  // Shift_JIS 'あ' = 0x82 0xA0, 'い' = 0x82 0xA2
  return [...header, 0x82, 0xa0, 0x82, 0xa2, ...footer];
}

export interface SyntheticDragResult {
  readonly dragEnterDefaultPrevented: boolean;
  readonly dragOverDefaultPrevented: boolean;
  readonly dropDefaultPrevented: boolean;
  readonly hadDragOverClassOnDragOver: boolean;
  readonly hasDragOverClassAfterDrop: boolean;
}

export async function dispatchSyntheticFileDrop(
  page: Page,
  targetSelectorInShadow: '.cm-content' | '.cm-gutters',
  fileName: string,
  bytes: readonly number[],
  mimeType = 'application/xml',
): Promise<SyntheticDragResult> {
  return page.evaluate(
    ({ selector, name, rawBytes, type }) => {
      const host = document.getElementById('cm-host');
      const target = host?.shadowRoot?.querySelector(selector);
      if (!host || !target) {
        throw new Error(`Missing target ${selector} inside #cm-host shadowRoot`);
      }

      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(rawBytes)], name, { type }));

      const dragEnter = new DragEvent('dragenter', {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: dt,
      });
      target.dispatchEvent(dragEnter);

      const dragOver = new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: dt,
      });
      target.dispatchEvent(dragOver);
      const hadDragOverClassOnDragOver = host.classList.contains('is-drag-over');

      const drop = new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: dt,
      });
      target.dispatchEvent(drop);

      return {
        dragEnterDefaultPrevented: dragEnter.defaultPrevented,
        dragOverDefaultPrevented: dragOver.defaultPrevented,
        dropDefaultPrevented: drop.defaultPrevented,
        hadDragOverClassOnDragOver,
        hasDragOverClassAfterDrop: host.classList.contains('is-drag-over'),
      };
    },
    { selector: targetSelectorInShadow, name: fileName, rawBytes: bytes, type: mimeType },
  );
}

export interface SyntheticTextDragResult {
  readonly dragEnterDefaultPrevented: boolean;
  readonly dragOverDefaultPrevented: boolean;
  readonly hadDragOverClass: boolean;
}

export async function dispatchSyntheticPlainTextDrag(
  page: Page,
  textPayload: string,
): Promise<SyntheticTextDragResult> {
  return page.evaluate((payload) => {
    const host = document.getElementById('cm-host');
    const target = host?.shadowRoot?.querySelector('.cm-content');
    if (!host || !target) {
      throw new Error('Missing .cm-content inside #cm-host shadowRoot');
    }

    const dt = new DataTransfer();
    dt.setData('text/plain', payload);

    const dragEnter = new DragEvent('dragenter', {
      bubbles: true,
      cancelable: true,
      composed: true,
      dataTransfer: dt,
    });
    target.dispatchEvent(dragEnter);

    const dragOver = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      composed: true,
      dataTransfer: dt,
    });
    target.dispatchEvent(dragOver);

    return {
      dragEnterDefaultPrevented: dragEnter.defaultPrevented,
      dragOverDefaultPrevented: dragOver.defaultPrevented,
      hadDragOverClass: host.classList.contains('is-drag-over'),
    };
  }, textPayload);
}
