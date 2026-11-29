import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import playwrightPkg from '@playwright/test/package.json' with { type: 'json' };
import axe, { type RunOptions } from 'axe-core';
import {
  detectPlatformShortcuts,
  readEditorCaretOffset,
  readEditorText,
  readShadowEditorDomState,
  t,
} from './helpers';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;
const THEMES = ['light', 'dark', 'high-contrast'] as const;

const WCAG2A_CHUNKS: readonly (readonly string[])[] = [
  [
    'area-alt',
    'aria-allowed-attr',
    'aria-braille-equivalent',
    'aria-command-name',
    'aria-conditional-attr',
    'aria-deprecated-role',
    'aria-hidden-body',
    'aria-hidden-focus',
    'aria-input-field-name',
    'aria-meter-name',
    'aria-progressbar-name',
    'aria-prohibited-attr',
    'aria-required-attr',
    'aria-required-children',
    'aria-required-parent',
    'aria-roledescription',
  ],
  [
    'aria-roles',
    'aria-tab-name',
    'aria-toggle-field-name',
    'aria-tooltip-name',
    'aria-valid-attr-value',
    'aria-valid-attr',
    'audio-caption',
    'blink',
    'button-name',
    'bypass',
    'definition-list',
    'dlitem',
    'document-title',
    'duplicate-id-aria',
    'form-field-multiple-labels',
    'frame-focusable-content',
  ],
  [
    'frame-title-unique',
    'frame-title',
    'html-has-lang',
    'html-lang-valid',
    'html-xml-lang-mismatch',
    'image-alt',
    'input-button-name',
    'input-image-alt',
    'label',
    'link-in-text-block',
    'link-name',
    'list',
    'listitem',
    'marquee',
    'meta-refresh',
  ],
  [
    'nested-interactive',
    'no-autoplay-audio',
    'object-alt',
    'p-as-heading',
    'role-img-alt',
    'scrollable-region-focusable',
    'select-name',
    'server-side-image-map',
    'summary-name',
    'svg-img-alt',
    'table-fake-caption',
    'td-has-header',
    'td-headers-attr',
    'th-has-data-cells',
    'video-caption',
  ],
];

const TARGETED_SINGLE_RULES = [
  'target-size',
  'label-content-name-mismatch',
  'document-title',
  'color-contrast',
  'button-name',
  'label',
  'aria-hidden-focus',
  'scrollable-region-focusable',
  'link-in-text-block',
  'nested-interactive',
] as const;

const CRASHING_TARGET_RULES = [
  'target-size',
  'label-content-name-mismatch',
  'nested-interactive',
] as const;

interface FirefoxDiagMonitor {
  crashCount: number;
  readonly pageErrors: string[];
}

interface AxeDiagnosticOptions {
  readonly tags?: readonly string[];
  readonly rules?: readonly string[];
  readonly disabledRules?: readonly string[];
  readonly include?: string;
  readonly exclude?: string;
  readonly legacyMode?: boolean;
  readonly runOptions?: RunOptions;
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function attachFirefoxDiagMonitor(page: Page): FirefoxDiagMonitor {
  const monitor: FirefoxDiagMonitor = {
    crashCount: 0,
    pageErrors: [],
  };
  page.on('crash', () => {
    monitor.crashCount += 1;
  });
  page.on('pageerror', (err) => {
    monitor.pageErrors.push(sanitizeSingleLine(err.message));
  });
  return monitor;
}

async function recordDiagResult(
  testInfo: TestInfo,
  label: string,
  payload: Readonly<Record<string, unknown>>,
  logLine: string,
): Promise<void> {
  console.log(logLine);
  await testInfo.attach(`${label}.json`, {
    body: JSON.stringify(payload, null, 2),
    contentType: 'application/json',
  });
}

async function runAxeDiagnostic(
  page: Page,
  testInfo: TestInfo,
  label: string,
  monitor: FirefoxDiagMonitor,
  options?: AxeDiagnosticOptions,
): Promise<boolean> {
  try {
    let builder = new AxeBuilder({ page });
    // Apply RunOptions before withRules/withTags/disableRules because AxeBuilder.options() overwrites this.option.
    if (options?.runOptions) {
      builder = builder.options(options.runOptions);
    }
    if (options?.rules && options.rules.length > 0) {
      builder = builder.withRules([...options.rules]);
    } else {
      builder = builder.withTags([...(options?.tags ?? WCAG_TAGS)]);
    }
    if (options?.disabledRules && options.disabledRules.length > 0) {
      builder = builder.disableRules([...options.disabledRules]);
    }
    if (options?.include) {
      builder = builder.include(options.include);
    }
    if (options?.exclude) {
      builder = builder.exclude(options.exclude);
    }
    if (options?.legacyMode) {
      builder = builder.setLegacyMode(true);
    }
    const results = await builder.analyze();
    const violationIds = results.violations.map((v) => v.id);
    const incompleteIds = results.incomplete.map((v) => v.id);
    const passTargetCount = results.passes.reduce((sum, r) => sum + r.nodes.length, 0);
    const logLine = `[diag] ${label} status=passed violations=${results.violations.length} violationIds=${JSON.stringify(violationIds)} incompleteIds=${JSON.stringify(incompleteIds)} passes=${results.passes.length} passTargets=${passTargetCount} inapplicable=${results.inapplicable.length} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
    await recordDiagResult(
      testInfo,
      label,
      {
        label,
        status: 'passed',
        violationCount: results.violations.length,
        violationIds,
        incompleteIds,
        passesCount: results.passes.length,
        passTargetCount,
        inapplicableCount: results.inapplicable.length,
        crashes: monitor.crashCount,
        pageErrors: monitor.pageErrors,
      },
      logLine,
    );
    return true;
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const message = sanitizeSingleLine(rawMessage);
    const logLine = `[diag] ${label} status=crashed crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)} message=${JSON.stringify(message)}`;
    await recordDiagResult(
      testInfo,
      label,
      {
        label,
        status: 'crashed',
        crashes: monitor.crashCount,
        pageErrors: monitor.pageErrors,
        message,
      },
      logLine,
    );
    return false;
  }
}

async function runScenarioSafely(
  testInfo: TestInfo,
  label: string,
  monitor: FirefoxDiagMonitor,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const message = sanitizeSingleLine(rawMessage);
    const logLine = `[diag] ${label} status=crashed phase=setup crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)} message=${JSON.stringify(message)}`;
    await recordDiagResult(
      testInfo,
      label,
      {
        label,
        status: 'crashed',
        phase: 'setup',
        crashes: monitor.crashCount,
        pageErrors: monitor.pageErrors,
        message,
      },
      logLine,
    );
  }
}

async function runTest1PreAxeSequence(page: Page): Promise<string[]> {
  const preViolationIds: string[] = [];

  await page.goto('./?lang=en');
  const editorContent = page.locator('#cm-host .cm-content');
  await expect(editorContent).toBeVisible();
  await expect(page.locator('.diag-message')).toContainText(t('en', 'preview.empty'));

  const r1 = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
  preViolationIds.push(...r1.violations.map((v) => `initial:${v.id}`));

  await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
  await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));
  const r2 = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
  preViolationIds.push(...r2.violations.map((v) => `sample:${v.id}`));

  await page.locator('#about-button').click();
  const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
  await expect(aboutDialog).toBeVisible();
  const r3 = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
  preViolationIds.push(...r3.violations.map((v) => `about:${v.id}`));
  await page.keyboard.press('Escape');
  await expect(aboutDialog).not.toBeVisible();
  await expect(page.locator('#about-button')).toBeFocused();

  await page.locator('#save-button').click();
  const saveDialog = page.locator('dialog.save-dialog');
  await expect(saveDialog).toBeVisible();
  await expect(page.locator('#save-filename-input')).toBeFocused();
  const r4 = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
  preViolationIds.push(...r4.violations.map((v) => `save:${v.id}`));
  await page.keyboard.press('Escape');
  await expect(saveDialog).not.toBeVisible();
  await expect(page.locator('#save-button')).toBeFocused();

  return preViolationIds;
}

interface DomShadowA11ySnapshot {
  readonly step: string;
  readonly lightDom: {
    readonly lang: string;
    readonly theme: string;
    readonly bodyChildren: number;
    readonly openDialogs: readonly string[];
    readonly activeElement: string;
    readonly headStyleCount: number;
    readonly docAdoptedSheets: number;
    readonly totalLightElements: number;
    readonly cmHostChildren: number;
    readonly cmHostAttrs: readonly string[];
    readonly cmHostClasses: readonly string[];
    readonly caretOffset: number;
    readonly docLength: number;
    readonly diagMessageText: string;
    readonly diagListChildren: number;
    readonly diagListItemBtnCount: number;
    readonly diagDetailsCount: number;
    readonly statusBarText: string;
    readonly hasWindowAxe: boolean;
    readonly axeVersion: string | null;
    readonly axeInjectedAttrCount: number;
  };
  readonly shadowDom: {
    readonly hasShadow: boolean;
    readonly childElementCount: number;
    readonly styleElementCount: number;
    readonly adoptedSheetCount: number;
    readonly adoptedSheetRuleCounts: readonly number[];
    readonly totalShadowElements: number;
    readonly shadowStyleAttrCount: number;
    readonly shadowActive: string | null;
    readonly cmEditorClasses: string | null;
    readonly cmContent: {
      readonly found: boolean;
      readonly contentEditable: string | null;
      readonly role: string | null;
      readonly ariaLabel: string | null;
      readonly ariaMultiline: string | null;
      readonly ariaPlaceholder: string | null;
      readonly tabIndex: string | null;
      readonly childElementCount: number;
      readonly lineCount: number;
      readonly docTextLength: number;
      readonly firstLinePreview: string;
    };
    readonly cmLintRangeCount: number;
    readonly cmLintErrorCount: number;
    readonly cmLintMarkerCount: number;
    readonly cmTooltipCount: number;
    readonly cmPanelClasses: readonly string[];
  };
  readonly a11yTree: {
    readonly pageAriaHash: string;
    readonly pageAriaLines: number;
    readonly pageAria: string;
    readonly bodyAriaHash: string;
    readonly bodyAriaLines: number;
    readonly bodyAria: string;
    readonly cmHostAriaHash: string;
    readonly cmHostAriaLines: number;
    readonly cmHostAria: string;
    readonly diagPaneAriaHash: string;
    readonly diagPaneAriaLines: number;
    readonly diagPaneAria: string;
  };
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function countLines(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  return text.split('\n').length;
}

async function safeAriaSnapshot(fn: () => Promise<string>): Promise<string> {
  try {
    return await fn();
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : String(err);
    return `ERROR: ${sanitizeSingleLine(raw)}`;
  }
}

async function captureDomShadowA11ySnapshot(
  page: Page,
  step: string,
): Promise<DomShadowA11ySnapshot> {
  const domData = await page.evaluate(() => {
    const describeEl = (el: Element | null): string => {
      if (!el) {
        return '(none)';
      }
      const id = el.id ? `#${el.id}` : '';
      const cls =
        typeof el.className === 'string' && el.className.trim().length > 0
          ? `.${el.className.trim().split(/\s+/).slice(0, 4).join('.')}`
          : '';
      return `${el.tagName.toLowerCase()}${id}${cls}`;
    };

    const host = document.getElementById('cm-host');
    const shadow = host?.shadowRoot ?? null;
    const rawCaret = host?.getAttribute('data-caret-offset');
    const parsedCaret = rawCaret !== null && rawCaret !== undefined ? Number(rawCaret) : -1;
    const rawDocLen = host?.getAttribute('data-doc-length');
    const parsedDocLen = rawDocLen !== null && rawDocLen !== undefined ? Number(rawDocLen) : -1;
    const axeGlobal = (globalThis as { readonly axe?: { readonly version?: unknown } }).axe;
    const diagListContainer = document.querySelector('.diag-list-container');
    const diagMsg = document.querySelector('.diag-message');
    const statusBar = document.querySelector('footer.status-bar');

    const cmEditor = shadow?.querySelector('.cm-editor') ?? null;
    const cmContent = shadow?.querySelector('.cm-content') ?? null;
    const lines = shadow ? Array.from(shadow.querySelectorAll('.cm-line')) : [];
    const adoptedRuleCounts: number[] = [];
    if (shadow) {
      for (const sheet of shadow.adoptedStyleSheets) {
        try {
          adoptedRuleCounts.push(sheet.cssRules.length);
        } catch {
          adoptedRuleCounts.push(-1);
        }
      }
    }

    return {
      lightDom: {
        lang: document.documentElement.lang,
        theme: document.documentElement.getAttribute('data-theme') ?? '',
        bodyChildren: document.body.childElementCount,
        openDialogs: Array.from(document.querySelectorAll('dialog[open]')).map((d) =>
          describeEl(d),
        ),
        activeElement: describeEl(document.activeElement),
        headStyleCount: document.head.querySelectorAll('style').length,
        docAdoptedSheets: document.adoptedStyleSheets.length,
        totalLightElements: document.querySelectorAll('*').length,
        cmHostChildren: host ? host.childElementCount : -1,
        cmHostAttrs: host ? Array.from(host.attributes).map((a) => `${a.name}=${a.value}`) : [],
        cmHostClasses: host ? Array.from(host.classList) : [],
        caretOffset: Number.isFinite(parsedCaret) ? parsedCaret : -1,
        docLength: Number.isFinite(parsedDocLen) ? parsedDocLen : -1,
        diagMessageText: (diagMsg?.textContent ?? '').replace(/[\r\n]+/g, ' ').trim(),
        diagListChildren: diagListContainer ? diagListContainer.childElementCount : -1,
        diagListItemBtnCount: document.querySelectorAll('.diag-list .diag-item-btn').length,
        diagDetailsCount: document.querySelectorAll('.diag-list details').length,
        statusBarText: (statusBar?.textContent ?? '').replace(/[\r\n]+/g, ' ').trim(),
        hasWindowAxe: typeof axeGlobal !== 'undefined',
        axeVersion: typeof axeGlobal?.version === 'string' ? axeGlobal.version : null,
        axeInjectedAttrCount: document.querySelectorAll('[data-axe], [id*="axe"]').length,
      },
      shadowDom: {
        hasShadow: shadow !== null,
        childElementCount: shadow ? shadow.childElementCount : -1,
        styleElementCount: shadow ? shadow.querySelectorAll('style').length : -1,
        adoptedSheetCount: shadow ? shadow.adoptedStyleSheets.length : -1,
        adoptedSheetRuleCounts: adoptedRuleCounts,
        totalShadowElements: shadow ? shadow.querySelectorAll('*').length : -1,
        shadowStyleAttrCount: shadow ? shadow.querySelectorAll('[style]').length : -1,
        shadowActive: shadow?.activeElement ? describeEl(shadow.activeElement) : null,
        cmEditorClasses: cmEditor ? cmEditor.className : null,
        cmContent: {
          found: cmContent !== null,
          contentEditable: cmContent?.getAttribute('contenteditable') ?? null,
          role: cmContent?.getAttribute('role') ?? null,
          ariaLabel: cmContent?.getAttribute('aria-label') ?? null,
          ariaMultiline: cmContent?.getAttribute('aria-multiline') ?? null,
          ariaPlaceholder: cmContent?.getAttribute('aria-placeholder') ?? null,
          tabIndex: cmContent?.getAttribute('tabindex') ?? null,
          childElementCount: cmContent ? cmContent.childElementCount : -1,
          lineCount: lines.length,
          docTextLength: lines.map((el) => el.textContent ?? '').join('\n').length,
          firstLinePreview: (lines[0]?.outerHTML ?? '').replace(/[\r\n]+/g, ' ').slice(0, 140),
        },
        cmLintRangeCount: shadow ? shadow.querySelectorAll('.cm-lintRange').length : -1,
        cmLintErrorCount: shadow ? shadow.querySelectorAll('.cm-lintRange-error').length : -1,
        cmLintMarkerCount: shadow ? shadow.querySelectorAll('.cm-lint-marker').length : -1,
        cmTooltipCount: shadow ? shadow.querySelectorAll('.cm-tooltip').length : -1,
        cmPanelClasses: shadow
          ? Array.from(shadow.querySelectorAll('.cm-panel')).map((el) => el.className)
          : [],
      },
    };
  });

  const pageAria = await safeAriaSnapshot(() => page.ariaSnapshot({ timeout: 5000 }));
  const bodyAria = await safeAriaSnapshot(() =>
    page.locator('body').ariaSnapshot({ timeout: 5000 }),
  );
  const cmHostAria = await safeAriaSnapshot(() =>
    page.locator('#cm-host').ariaSnapshot({ timeout: 5000 }),
  );
  const diagPaneAria = await safeAriaSnapshot(() =>
    page.locator('section[aria-labelledby="diagnostics-pane-heading"]').ariaSnapshot({
      timeout: 5000,
    }),
  );

  return {
    step,
    lightDom: domData.lightDom,
    shadowDom: domData.shadowDom,
    a11yTree: {
      pageAriaHash: fnv1aHash(pageAria),
      pageAriaLines: countLines(pageAria),
      pageAria,
      bodyAriaHash: fnv1aHash(bodyAria),
      bodyAriaLines: countLines(bodyAria),
      bodyAria,
      cmHostAriaHash: fnv1aHash(cmHostAria),
      cmHostAriaLines: countLines(cmHostAria),
      cmHostAria,
      diagPaneAriaHash: fnv1aHash(diagPaneAria),
      diagPaneAriaLines: countLines(diagPaneAria),
      diagPaneAria,
    },
  };
}

function diffSnapshots(
  prev: DomShadowA11ySnapshot,
  next: DomShadowA11ySnapshot,
): Record<string, { before: unknown; after: unknown }> {
  const trackedPairs: readonly (readonly [string, unknown, unknown])[] = [
    ['light.totalElements', prev.lightDom.totalLightElements, next.lightDom.totalLightElements],
    ['light.headStyleCount', prev.lightDom.headStyleCount, next.lightDom.headStyleCount],
    ['light.docAdoptedSheets', prev.lightDom.docAdoptedSheets, next.lightDom.docAdoptedSheets],
    ['light.activeElement', prev.lightDom.activeElement, next.lightDom.activeElement],
    ['light.openDialogs', prev.lightDom.openDialogs, next.lightDom.openDialogs],
    [
      'light.diagListItemBtnCount',
      prev.lightDom.diagListItemBtnCount,
      next.lightDom.diagListItemBtnCount,
    ],
    ['light.hasWindowAxe', prev.lightDom.hasWindowAxe, next.lightDom.hasWindowAxe],
    [
      'light.axeInjectedAttrCount',
      prev.lightDom.axeInjectedAttrCount,
      next.lightDom.axeInjectedAttrCount,
    ],
    ['light.docLength', prev.lightDom.docLength, next.lightDom.docLength],
    [
      'shadow.totalElements',
      prev.shadowDom.totalShadowElements,
      next.shadowDom.totalShadowElements,
    ],
    [
      'shadow.styleElementCount',
      prev.shadowDom.styleElementCount,
      next.shadowDom.styleElementCount,
    ],
    [
      'shadow.adoptedSheetCount',
      prev.shadowDom.adoptedSheetCount,
      next.shadowDom.adoptedSheetCount,
    ],
    [
      'shadow.styleAttrCount',
      prev.shadowDom.shadowStyleAttrCount,
      next.shadowDom.shadowStyleAttrCount,
    ],
    ['shadow.active', prev.shadowDom.shadowActive, next.shadowDom.shadowActive],
    [
      'shadow.cmContentChildren',
      prev.shadowDom.cmContent.childElementCount,
      next.shadowDom.cmContent.childElementCount,
    ],
    [
      'shadow.cmContentLines',
      prev.shadowDom.cmContent.lineCount,
      next.shadowDom.cmContent.lineCount,
    ],
    ['shadow.cmLintRangeCount', prev.shadowDom.cmLintRangeCount, next.shadowDom.cmLintRangeCount],
    [
      'shadow.cmLintMarkerCount',
      prev.shadowDom.cmLintMarkerCount,
      next.shadowDom.cmLintMarkerCount,
    ],
    ['a11y.pageAriaHash', prev.a11yTree.pageAriaHash, next.a11yTree.pageAriaHash],
    ['a11y.bodyAriaHash', prev.a11yTree.bodyAriaHash, next.a11yTree.bodyAriaHash],
    ['a11y.cmHostAriaHash', prev.a11yTree.cmHostAriaHash, next.a11yTree.cmHostAriaHash],
    ['a11y.diagPaneAriaHash', prev.a11yTree.diagPaneAriaHash, next.a11yTree.diagPaneAriaHash],
  ];

  const diffs: Record<string, { before: unknown; after: unknown }> = {};
  for (const [key, before, after] of trackedPairs) {
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      diffs[key] = { before, after };
    }
  }
  return diffs;
}

interface ConfigurablePreAxeOptions {
  readonly runAtSteps: readonly [boolean, boolean, boolean, boolean];
  readonly legacyMode?: boolean;
  readonly excludeCmHost?: boolean;
  readonly disabledRules?: readonly string[];
}

async function runConfiguredPreAxeBuilder(
  page: Page,
  options: ConfigurablePreAxeOptions,
): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags([...WCAG_TAGS]);
  if (options.disabledRules && options.disabledRules.length > 0) {
    builder = builder.disableRules([...options.disabledRules]);
  }
  if (options.excludeCmHost) {
    builder = builder.exclude('#cm-host');
  }
  if (options.legacyMode) {
    builder = builder.setLegacyMode(true);
  }
  const results = await builder.analyze();
  return results.violations.map((v) => v.id);
}

async function runTest1ConfigurableSequence(
  page: Page,
  options: ConfigurablePreAxeOptions,
): Promise<{ readonly axeStepsRun: number; readonly violationIds: string[] }> {
  const violationIds: string[] = [];
  let axeStepsRun = 0;

  await page.goto('./?lang=en');
  const editorContent = page.locator('#cm-host .cm-content');
  await expect(editorContent).toBeVisible();
  await expect(page.locator('.diag-message')).toContainText(t('en', 'preview.empty'));
  if (options.runAtSteps[0]) {
    axeStepsRun += 1;
    const ids = await runConfiguredPreAxeBuilder(page, options);
    violationIds.push(...ids.map((id) => `initial:${id}`));
  }

  await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
  await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));
  if (options.runAtSteps[1]) {
    axeStepsRun += 1;
    const ids = await runConfiguredPreAxeBuilder(page, options);
    violationIds.push(...ids.map((id) => `sample:${id}`));
  }

  await page.locator('#about-button').click();
  const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
  await expect(aboutDialog).toBeVisible();
  if (options.runAtSteps[2]) {
    axeStepsRun += 1;
    const ids = await runConfiguredPreAxeBuilder(page, options);
    violationIds.push(...ids.map((id) => `about:${id}`));
  }
  await page.keyboard.press('Escape');
  await expect(aboutDialog).not.toBeVisible();
  await expect(page.locator('#about-button')).toBeFocused();

  await page.locator('#save-button').click();
  const saveDialog = page.locator('dialog.save-dialog');
  await expect(saveDialog).toBeVisible();
  await expect(page.locator('#save-filename-input')).toBeFocused();
  if (options.runAtSteps[3]) {
    axeStepsRun += 1;
    const ids = await runConfiguredPreAxeBuilder(page, options);
    violationIds.push(...ids.map((id) => `save:${id}`));
  }
  await page.keyboard.press('Escape');
  await expect(saveDialog).not.toBeVisible();
  await expect(page.locator('#save-button')).toBeFocused();

  return { axeStepsRun, violationIds };
}

async function runModAMalformedAndWaitDiag(
  page: Page,
  label: string,
  monitor: FirefoxDiagMonitor,
): Promise<{
  readonly reachedPhase: string;
  readonly docLength: number;
  readonly diagBtnCount: number;
}> {
  await page.locator('#cm-host .cm-content').click();
  const shortcuts = await detectPlatformShortcuts(page);
  await page.keyboard.press(`${shortcuts.mod}+a`);
  console.log(`[diag] ${label} phase=after-mod-a crashes=${monitor.crashCount}`);
  await page.keyboard.type('<root><broken></root>');
  console.log(`[diag] ${label} phase=after-type-malformed crashes=${monitor.crashCount}`);
  await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
  await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.notWellFormed'));
  const domState = await readShadowEditorDomState(page);
  const diagBtnCount = await page.locator('.diag-list .diag-item-btn').count();
  return { reachedPhase: 'after-diag-visible', docLength: domState.docLength, diagBtnCount };
}

interface Stage1MutationEntry {
  readonly rootKind: 'document' | 'shadow';
  readonly type: string;
  readonly target: string;
  readonly attributeName: string | null;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly addedCount: number;
  readonly removedCount: number;
}

interface AriaJsonSummary {
  readonly nodeCount: number;
  readonly roleCounts: Readonly<Record<string, number>>;
  readonly interactiveNames: readonly string[];
  readonly treeHash: string;
}

interface Stage1DetailedState {
  readonly step: string;
  readonly hasFocus: boolean;
  readonly activeElement: string;
  readonly shadowActiveElement: string | null;
  readonly ariaHiddenNodes: readonly string[];
  readonly inertNodes: readonly string[];
  readonly openDialogs: readonly string[];
  readonly iframeCount: number;
  readonly headStyleCount: number;
  readonly bodyStyleCount: number;
  readonly fontCount: number;
  readonly docAdoptedSheets: number;
  readonly shadowAdoptedSheets: number;
  readonly shadowStyleTags: number;
  readonly shadowNodesTotal: number;
  readonly cmContentAttrs: readonly string[];
  readonly cmLineCount: number;
  readonly windowAxePresent: boolean;
  readonly windowAxeKeys: readonly string[];
  readonly axeDomAttrCount: number;
  readonly ariaJsonSummary: AriaJsonSummary;
}

function summarizeAriaJson(root: unknown): AriaJsonSummary {
  const roleCounts: Record<string, number> = {};
  const interactiveNames: string[] = [];
  let nodeCount = 0;

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item);
      }
      return;
    }
    if (typeof node !== 'object' || node === null) {
      return;
    }
    nodeCount += 1;
    const record = node as Readonly<Record<string, unknown>>;
    const role = typeof record.role === 'string' ? record.role : '(none)';
    roleCounts[role] = (roleCounts[role] ?? 0) + 1;
    if (
      role === 'button' ||
      role === 'textbox' ||
      role === 'combobox' ||
      role === 'checkbox' ||
      role === 'dialog' ||
      role === 'link'
    ) {
      const name = typeof record.name === 'string' ? record.name : '';
      interactiveNames.push(`${role}:${name}`);
    }
    if ('children' in record) {
      visit(record.children);
    }
  };

  visit(root);
  const serialized = JSON.stringify(root) ?? '';
  return {
    nodeCount,
    roleCounts,
    interactiveNames,
    treeHash: fnv1aHash(serialized),
  };
}

interface Stage1DiagWindow {
  __xmlensStage1Mut?: {
    active: boolean;
    records: Stage1MutationEntry[];
  };
  __xmlensStage1Hooked?: boolean;
}

async function installStage1MutationObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as unknown as Stage1DiagWindow;
    win.__xmlensStage1Mut = { active: false, records: [] };
    if (win.__xmlensStage1Hooked) {
      return;
    }
    win.__xmlensStage1Hooked = true;

    const describeNode = (node: Node): string => {
      if (!(node instanceof Element)) {
        return node.nodeName;
      }
      const id = node.id ? `#${node.id}` : '';
      const cls =
        typeof node.className === 'string' && node.className.trim().length > 0
          ? `.${node.className.trim().split(/\s+/).slice(0, 3).join('.')}`
          : '';
      return `${node.tagName.toLowerCase()}${id}${cls}`;
    };

    const MAX_MUT = 200;
    const makeObserver = (rootKind: 'document' | 'shadow'): MutationObserver =>
      new MutationObserver((list) => {
        const state = win.__xmlensStage1Mut;
        if (!state || !state.active) {
          return;
        }
        for (const rec of list) {
          if (state.records.length >= MAX_MUT) {
            break;
          }
          const targetEl = rec.target instanceof Element ? rec.target : null;
          state.records.push({
            rootKind,
            type: rec.type,
            target: describeNode(rec.target),
            attributeName: rec.attributeName,
            oldValue: rec.oldValue,
            newValue:
              rec.type === 'attributes' && targetEl && rec.attributeName
                ? targetEl.getAttribute(rec.attributeName)
                : null,
            addedCount: rec.addedNodes.length,
            removedCount: rec.removedNodes.length,
          });
        }
      });

    const obsInit: MutationObserverInit = {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      characterData: true,
    };

    try {
      makeObserver('document').observe(document, obsInit);
    } catch {
      // Ignore observer setup issues.
    }

    const origAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function attachShadowStage1(
      this: Element,
      init: ShadowRootInit,
    ): ShadowRoot {
      const shadow = origAttachShadow.call(this, init);
      try {
        makeObserver('shadow').observe(shadow, obsInit);
      } catch {
        // Ignore shadow observer issues.
      }
      return shadow;
    };
  });
}

async function captureStage1DetailedState(page: Page, step: string): Promise<Stage1DetailedState> {
  const dom = await page.evaluate(() => {
    const describeEl = (el: Element | null): string => {
      if (!el) {
        return '(none)';
      }
      const id = el.id ? `#${el.id}` : '';
      const cls =
        typeof el.className === 'string' && el.className.trim().length > 0
          ? `.${el.className.trim().split(/\s+/).slice(0, 4).join('.')}`
          : '';
      return `${el.tagName.toLowerCase()}${id}${cls}`;
    };

    const host = document.getElementById('cm-host');
    const shadow = host?.shadowRoot ?? null;
    const cmContent = shadow?.querySelector('.cm-content') ?? null;
    const axeObj = (globalThis as { readonly axe?: Readonly<Record<string, unknown>> }).axe;

    return {
      hasFocus: document.hasFocus(),
      activeElement: describeEl(document.activeElement),
      shadowActiveElement: shadow?.activeElement ? describeEl(shadow.activeElement) : null,
      ariaHiddenNodes: Array.from(document.querySelectorAll('[aria-hidden]')).map(
        (el) => `${describeEl(el)}=${el.getAttribute('aria-hidden') ?? ''}`,
      ),
      inertNodes: Array.from(document.querySelectorAll('[inert]')).map((el) => describeEl(el)),
      openDialogs: Array.from(document.querySelectorAll('dialog[open]')).map((el) =>
        describeEl(el),
      ),
      iframeCount: document.getElementsByTagName('iframe').length,
      headStyleCount: document.head.querySelectorAll('style').length,
      bodyStyleCount: document.body.querySelectorAll('style').length,
      fontCount: document.fonts.size,
      docAdoptedSheets: document.adoptedStyleSheets.length,
      shadowAdoptedSheets: shadow ? shadow.adoptedStyleSheets.length : -1,
      shadowStyleTags: shadow ? shadow.querySelectorAll('style').length : -1,
      shadowNodesTotal: shadow ? shadow.querySelectorAll('*').length : -1,
      cmContentAttrs: cmContent
        ? Array.from(cmContent.attributes).map((a) => `${a.name}=${a.value}`)
        : [],
      cmLineCount: shadow ? shadow.querySelectorAll('.cm-line').length : -1,
      windowAxePresent: typeof axeObj === 'object' && axeObj !== null,
      windowAxeKeys: axeObj ? Object.keys(axeObj).sort() : [],
      axeDomAttrCount: document.querySelectorAll('[data-axe], [id*="axe"]').length,
    };
  });

  let ariaJson: unknown;
  try {
    ariaJson = await page.ariaSnapshotJSON({ depth: 6, timeout: 5000 });
  } catch (err: unknown) {
    ariaJson = { error: err instanceof Error ? err.message : String(err) };
  }

  return {
    step,
    ...dom,
    ariaJsonSummary: summarizeAriaJson(ariaJson),
  };
}

function diffStage1States(
  before: Stage1DetailedState,
  after: Stage1DetailedState,
): Record<string, { before: unknown; after: unknown }> {
  const pairs: readonly (readonly [string, unknown, unknown])[] = [
    ['hasFocus', before.hasFocus, after.hasFocus],
    ['activeElement', before.activeElement, after.activeElement],
    ['shadowActiveElement', before.shadowActiveElement, after.shadowActiveElement],
    ['ariaHiddenNodes', before.ariaHiddenNodes, after.ariaHiddenNodes],
    ['inertNodes', before.inertNodes, after.inertNodes],
    ['openDialogs', before.openDialogs, after.openDialogs],
    ['iframeCount', before.iframeCount, after.iframeCount],
    ['headStyleCount', before.headStyleCount, after.headStyleCount],
    ['bodyStyleCount', before.bodyStyleCount, after.bodyStyleCount],
    ['fontCount', before.fontCount, after.fontCount],
    ['docAdoptedSheets', before.docAdoptedSheets, after.docAdoptedSheets],
    ['shadowAdoptedSheets', before.shadowAdoptedSheets, after.shadowAdoptedSheets],
    ['shadowStyleTags', before.shadowStyleTags, after.shadowStyleTags],
    ['shadowNodesTotal', before.shadowNodesTotal, after.shadowNodesTotal],
    ['cmContentAttrs', before.cmContentAttrs, after.cmContentAttrs],
    ['cmLineCount', before.cmLineCount, after.cmLineCount],
    ['windowAxePresent', before.windowAxePresent, after.windowAxePresent],
    ['axeDomAttrCount', before.axeDomAttrCount, after.axeDomAttrCount],
    ['ariaNodeCount', before.ariaJsonSummary.nodeCount, after.ariaJsonSummary.nodeCount],
    ['ariaRoleCounts', before.ariaJsonSummary.roleCounts, after.ariaJsonSummary.roleCounts],
    ['ariaTreeHash', before.ariaJsonSummary.treeHash, after.ariaJsonSummary.treeHash],
  ];
  const diffs: Record<string, { before: unknown; after: unknown }> = {};
  for (const [key, b, a] of pairs) {
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      diffs[key] = { before: b, after: a };
    }
  }
  return diffs;
}

type F26InterceptMode =
  | 'baseline'
  | 'worker-calc-no-dom'
  | 'worker-strip-diags'
  | 'block-diag-list'
  | 'block-diag-list-and-live'
  | 'strip-cm-lint-classes';

interface F26WorkerEventRecord {
  readonly wellFormed: boolean;
  readonly diagCount: number;
  readonly elementCount: number;
  readonly forwardedToApp: boolean;
}

interface F26InitState {
  mode: F26InterceptMode;
  active: boolean;
  workerRecords: F26WorkerEventRecord[];
  blockedDiagListCount: number;
  blockedLiveMsgCount: number;
  strippedCmLintCount: number;
}

interface F26DiagWindow {
  __xmlensF26?: F26InitState;
  __xmlensF26Hooked?: boolean;
}

async function installF26DiagGate(page: Page, mode: F26InterceptMode): Promise<void> {
  await page.addInitScript((initMode: F26InterceptMode) => {
    const win = window as unknown as F26DiagWindow;
    const state: F26InitState = {
      mode: initMode,
      active: false,
      workerRecords: [],
      blockedDiagListCount: 0,
      blockedLiveMsgCount: 0,
      strippedCmLintCount: 0,
    };
    win.__xmlensF26 = state;
    if (win.__xmlensF26Hooked) {
      return;
    }
    win.__xmlensF26Hooked = true;

    const listenerMap = new WeakMap<EventListenerOrEventListenerObject, EventListener>();
    const origWorkerAdd = Worker.prototype.addEventListener;
    const origWorkerRemove = Worker.prototype.removeEventListener;

    Worker.prototype.addEventListener = function addEventListenerWithDiag(
      this: Worker,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ): void {
      if (!listener) {
        return;
      }
      if (type !== 'message') {
        origWorkerAdd.call(this, type, listener, options);
        return;
      }
      const wrapped: EventListener = function wrappedWorkerMessage(this: Worker, evt: Event): void {
        const msgEvt = evt instanceof MessageEvent ? evt : null;
        const payload = msgEvt?.data as
          | {
              readonly type?: unknown;
              readonly ok?: unknown;
              readonly result?: {
                readonly wellFormed?: unknown;
                readonly diagnostics?: readonly unknown[];
                readonly elementCount?: unknown;
              };
            }
          | undefined;
        let evtToForward: Event = evt;
        if (
          state.active &&
          payload &&
          payload.type === 'checkWellFormedness' &&
          payload.ok === true &&
          payload.result
        ) {
          const wellFormed = Boolean(payload.result.wellFormed);
          const diagCount = Array.isArray(payload.result.diagnostics)
            ? payload.result.diagnostics.length
            : -1;
          const elementCount =
            typeof payload.result.elementCount === 'number' ? payload.result.elementCount : -1;

          if (state.mode === 'worker-calc-no-dom') {
            state.workerRecords.push({
              wellFormed,
              diagCount,
              elementCount,
              forwardedToApp: false,
            });
            return;
          }
          if (state.mode === 'worker-strip-diags') {
            state.workerRecords.push({
              wellFormed,
              diagCount,
              elementCount,
              forwardedToApp: true,
            });
            evtToForward = new MessageEvent('message', {
              data: {
                ...payload,
                result: {
                  ...payload.result,
                  diagnostics: [],
                  truncatedDiagnostics: false,
                },
              },
            });
          } else {
            state.workerRecords.push({
              wellFormed,
              diagCount,
              elementCount,
              forwardedToApp: true,
            });
          }
        }
        if (typeof listener === 'function') {
          listener.call(this, evtToForward);
        } else {
          listener.handleEvent(evtToForward);
        }
      };
      listenerMap.set(listener, wrapped);
      origWorkerAdd.call(this, type, wrapped, options);
    };

    Worker.prototype.removeEventListener = function removeEventListenerWithDiag(
      this: Worker,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ): void {
      if (!listener) {
        return;
      }
      if (type === 'message') {
        const mapped = listenerMap.get(listener);
        if (mapped) {
          origWorkerRemove.call(this, type, mapped, options);
          return;
        }
      }
      origWorkerRemove.call(this, type, listener, options);
    };

    const origAppendChild = Element.prototype.appendChild;
    Element.prototype.appendChild = function appendChildWithDiag<T extends Node>(
      this: Element,
      node: T,
    ): T {
      if (
        state.active &&
        (state.mode === 'block-diag-list' || state.mode === 'block-diag-list-and-live') &&
        this.classList.contains('diag-list-container')
      ) {
        state.blockedDiagListCount += 1;
        return node;
      }
      return origAppendChild.call(this, node) as T;
    };

    const textContentDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
    if (textContentDesc?.set) {
      const origTextContentSet = textContentDesc.set;
      Object.defineProperty(Node.prototype, 'textContent', {
        configurable: textContentDesc.configurable ?? true,
        enumerable: textContentDesc.enumerable ?? true,
        ...(textContentDesc.get !== undefined ? { get: textContentDesc.get } : {}),
        set(this: Node, value: string | null) {
          if (
            state.active &&
            state.mode === 'block-diag-list-and-live' &&
            this instanceof Element &&
            this.classList.contains('diag-message')
          ) {
            state.blockedLiveMsgCount += 1;
            return;
          }
          origTextContentSet.call(this, value);
        },
      });
    }

    const sanitizeLintClasses = (raw: string): string =>
      raw
        .split(/\s+/)
        .filter((token) => token.length > 0 && !/^cm-lint(Range|Point|-marker)/.test(token))
        .join(' ');

    const classNameDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'className');
    if (classNameDesc?.set) {
      const origClassNameSet = classNameDesc.set;
      Object.defineProperty(Element.prototype, 'className', {
        configurable: classNameDesc.configurable ?? true,
        enumerable: classNameDesc.enumerable ?? true,
        ...(classNameDesc.get !== undefined ? { get: classNameDesc.get } : {}),
        set(this: Element, value: string) {
          if (
            state.active &&
            state.mode === 'strip-cm-lint-classes' &&
            typeof value === 'string' &&
            /cm-lint(Range|Point|-marker)/.test(value)
          ) {
            state.strippedCmLintCount += 1;
            origClassNameSet.call(this, sanitizeLintClasses(value));
            return;
          }
          origClassNameSet.call(this, value);
        },
      });
    }

    const origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function setAttributeWithDiag(
      this: Element,
      name: string,
      value: string,
    ): void {
      if (
        state.active &&
        state.mode === 'strip-cm-lint-classes' &&
        name.toLowerCase() === 'class' &&
        typeof value === 'string' &&
        /cm-lint(Range|Point|-marker)/.test(value)
      ) {
        state.strippedCmLintCount += 1;
        origSetAttr.call(this, name, sanitizeLintClasses(value));
        return;
      }
      origSetAttr.call(this, name, value);
    };
  }, mode);
}

test.describe('Diagnostic: Firefox AxeBuilder crash isolation', () => {
  test.skip(({ browserName }) => browserName !== 'firefox', 'Firefox-only diagnostic spec');

  test('F0: record Firefox, Playwright, and axe-core environment metadata', async ({
    page,
    browser,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F0-env', monitor, async () => {
      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      const results = await new AxeBuilder({ page }).withRules(['document-title']).analyze();
      const payload = {
        browserName: browser.browserType().name(),
        browserVersion: browser.version(),
        playwrightVersion: playwrightPkg.version,
        axeEngineName: results.testEngine.name,
        axeVersion: results.testEngine.version,
        userAgent: results.testEnvironment.userAgent,
        viewport: {
          width: results.testEnvironment.windowWidth,
          height: results.testEnvironment.windowHeight,
        },
        crashes: monitor.crashCount,
        pageErrors: monitor.pageErrors,
      };
      const logLine = `[diag] F0-env browser=${payload.browserName}@${payload.browserVersion} playwright=${payload.playwrightVersion} axe=${payload.axeEngineName}@${payload.axeVersion} userAgent=${JSON.stringify(payload.userAgent)} crashes=${monitor.crashCount}`;
      await recordDiagResult(testInfo, 'F0-env', payload, logLine);
    });
  });

  test('F1: initial empty page axe (all WCAG 2.2 AA tags)', async ({ page }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F1-initial-empty', monitor, async () => {
      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F1-initial-empty', monitor);
    });
  });

  test('F2: sample loaded axe', async ({ page }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F2-sample-loaded', monitor, async () => {
      await page.goto('./?lang=en');
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await runAxeDiagnostic(page, testInfo, 'F2-sample-loaded', monitor);
    });
  });

  test('F3: About dialog open axe', async ({ page }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F3-about-dialog', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#about-button').click();
      await expect(page.locator('dialog.about-dialog:not(.save-dialog)')).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F3-about-dialog', monitor);
    });
  });

  test('F4: malformed XML + Search panel open axe (all rules)', async ({ page }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F4-malformed-search-all-rules', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F4-malformed-search-all-rules', monitor);
    });
  });

  test('F5: malformed XML + Search panel open axe (color-contrast disabled)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(
      testInfo,
      'F5-malformed-search-no-color-contrast',
      monitor,
      async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await page.locator('#search-button').click();
        await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
        await runAxeDiagnostic(page, testInfo, 'F5-malformed-search-no-color-contrast', monitor, {
          disabledRules: ['color-contrast'],
        });
      },
    );
  });

  test('F6: malformed XML + Search panel sequential Light -> Dark -> High contrast axe', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F6-setup', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();

      for (let index = 0; index < THEMES.length; index++) {
        const theme = THEMES[index];
        if (!theme) {
          continue;
        }
        const label = `F6[${index + 1}/${theme}]`;
        try {
          await page.locator('#theme-select').selectOption(theme);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        } catch (err: unknown) {
          const message = sanitizeSingleLine(err instanceof Error ? err.message : String(err));
          const logLine = `[diag] ${label} status=crashed phase=setup crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)} message=${JSON.stringify(message)}`;
          await recordDiagResult(
            testInfo,
            label,
            {
              label,
              status: 'crashed',
              phase: 'setup',
              crashes: monitor.crashCount,
              pageErrors: monitor.pageErrors,
              message,
            },
            logLine,
          );
          continue;
        }
        await runAxeDiagnostic(page, testInfo, label, monitor);
      }
    });
  });

  test('F7: malformed XML without Search panel axe (all rules)', async ({ page }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F7-malformed-no-search', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F7-malformed-no-search', monitor);
    });
  });

  test('F8: malformed XML without Search panel axe (.exclude #cm-host)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F8-malformed-no-search-exclude-cm', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F8-malformed-no-search-exclude-cm', monitor, {
        exclude: '#cm-host',
      });
    });
  });

  test('F9: malformed XML without Search panel axe (.include #cm-host)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F9-malformed-no-search-include-cm', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F9-malformed-no-search-include-cm', monitor, {
        include: '#cm-host',
      });
    });
  });

  test('F10: malformed XML + Search panel open axe (.exclude #cm-host)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F10-malformed-search-exclude-cm', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F10-malformed-search-exclude-cm', monitor, {
        exclude: '#cm-host',
      });
    });
  });

  test('F11: well-formed sample + Search panel open axe (all rules)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F11-sample-search-all-rules', monitor, async () => {
      await page.goto('./?lang=en');
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      await runAxeDiagnostic(page, testInfo, 'F11-sample-search-all-rules', monitor);
    });
  });

  for (const tag of WCAG_TAGS) {
    test(`F12[${tag}]: malformed XML + Search panel open axe (single tag ${tag})`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F12-${tag}`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await page.locator('#search-button').click();
        await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
        await runAxeDiagnostic(page, testInfo, label, monitor, { tags: [tag] });
      });
    });
  }

  test('F13: 4 sequential axe runs -> Mod+A well-formed XML edit length check (no diag wait)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F13-after-4-axe-wellformed-edit';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const preViolationIds = await runTest1PreAxeSequence(page);
      await page.locator('#cm-host .cm-content').click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      const wellFormedXml = '<root><ok/></root>';
      await page.keyboard.type(wellFormedXml);

      const text = await readEditorText(page);
      const domState = await readShadowEditorDomState(page);
      const status = text.length === wellFormedXml.length ? 'passed' : 'length-mismatch';
      const logLine = `[diag] ${label} status=${status} textLength=${text.length} expectedLength=${wellFormedXml.length} docLength=${domState.docLength} preAxeViolations=${JSON.stringify(preViolationIds)} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status,
          textLength: text.length,
          expectedLength: wellFormedXml.length,
          docLength: domState.docLength,
          preViolationIds,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F14: 4 sequential axe runs -> Mod+A malformed XML + diag-list wait (Test 1 reproduction)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F14-after-4-axe-malformed-diag';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const preViolationIds = await runTest1PreAxeSequence(page);
      await page.locator('#cm-host .cm-content').click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.notWellFormed'),
      );
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} preAxeViolations=${JSON.stringify(preViolationIds)} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          preViolationIds,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F15a: malformed XML repeated diagnostics & interaction without axe (5 cycles)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F15a-malformed-repeat-no-axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      const editorContent = page.locator('#cm-host .cm-content');
      await expect(editorContent).toBeVisible();
      const shortcuts = await detectPlatformShortcuts(page);
      const caretOffsets: number[] = [];

      for (let cycle = 1; cycle <= 5; cycle++) {
        await editorContent.click();
        if (cycle > 1) {
          await page.keyboard.press(`${shortcuts.mod}+a`);
        }
        const malformed = cycle % 2 === 1 ? '<root><broken></root>' : '<root><broken2></root>';
        await page.keyboard.type(malformed);

        const firstDiagBtn = page.locator('.diag-list .diag-item-btn').first();
        await expect(firstDiagBtn).toBeVisible();
        await expect(page.locator('footer.status-bar')).toContainText(
          t('en', 'statusBar.notWellFormed'),
        );

        await firstDiagBtn.click();
        caretOffsets.push(await readEditorCaretOffset(page));

        if (cycle === 1 || cycle === 3) {
          await page.locator('#search-button').click();
          await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
          for (const theme of THEMES) {
            await page.locator('#theme-select').selectOption(theme);
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          }
          await page.locator('#theme-select').selectOption('light');
          await page.locator('#cm-host .cm-panel.cm-search [name=close]').click();
          await expect(page.locator('#cm-host .cm-panel.cm-search')).not.toBeVisible();
        }
      }

      const logLine = `[diag] ${label} status=passed cycles=5 caretOffsets=${JSON.stringify(caretOffsets)} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          cycles: 5,
          caretOffsets,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F15b: Test 1 full dialog + Mod+A malformed XML + diag-list + Search sequence without axe', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F15b-test1-sequence-no-axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      const editorContent = page.locator('#cm-host .cm-content');
      await expect(editorContent).toBeVisible();
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );

      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();

      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(saveDialog).not.toBeVisible();

      await editorContent.click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.notWellFormed'),
      );
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();

      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  for (const ruleId of TARGETED_SINGLE_RULES) {
    test(`F16-rule[${ruleId}]: malformed XML without Search panel (single rule)`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F16-rule-${ruleId}`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await runAxeDiagnostic(page, testInfo, label, monitor, { rules: [ruleId] });
      });
    });
  }

  for (let index = 0; index < WCAG2A_CHUNKS.length; index++) {
    const chunk = WCAG2A_CHUNKS[index];
    if (!chunk) {
      continue;
    }
    const chunkNumber = index + 1;
    test(`F16-wcag2a-chunk[${chunkNumber}/${WCAG2A_CHUNKS.length}]: malformed XML without Search panel`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F16-wcag2a-chunk-${chunkNumber}of${WCAG2A_CHUNKS.length}`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await runAxeDiagnostic(page, testInfo, label, monitor, { rules: chunk });
      });
    });
  }

  const domScopeComparisons: readonly {
    readonly id: string;
    readonly options: AxeDiagnosticOptions;
  }[] = [
    {
      id: 'F17-target-size-exclude-cm',
      options: { rules: ['target-size'], exclude: '#cm-host' },
    },
    {
      id: 'F17-target-size-include-cm',
      options: { rules: ['target-size'], include: '#cm-host' },
    },
    {
      id: 'F17-target-size-exclude-diag',
      options: { rules: ['target-size'], exclude: '.diag-pane' },
    },
    {
      id: 'F17-target-size-include-diag',
      options: { rules: ['target-size'], include: '.diag-pane' },
    },
    {
      id: 'F17-label-mismatch-exclude-cm',
      options: { rules: ['label-content-name-mismatch'], exclude: '#cm-host' },
    },
    {
      id: 'F17-label-mismatch-include-cm',
      options: { rules: ['label-content-name-mismatch'], include: '#cm-host' },
    },
    {
      id: 'F17-alltags-exclude-diag',
      options: { exclude: '.diag-pane' },
    },
    {
      id: 'F17-alltags-include-diag',
      options: { include: '.diag-pane' },
    },
  ];

  for (const scenario of domScopeComparisons) {
    test(`${scenario.id}: malformed XML without Search panel`, async ({ page }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      await runScenarioSafely(testInfo, scenario.id, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await runAxeDiagnostic(page, testInfo, scenario.id, monitor, scenario.options);
      });
    });
  }

  test('F18: malformed XML without Search panel axe (legacyMode=true, all WCAG tags)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F18-malformed-no-search-legacy-mode';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await runAxeDiagnostic(page, testInfo, label, monitor, { legacyMode: true });
    });
  });

  const f19ScopeComparisons: readonly {
    readonly id: string;
    readonly options: AxeDiagnosticOptions;
  }[] = [
    {
      id: 'F19-nested-exclude-cm',
      options: { rules: ['nested-interactive'], exclude: '#cm-host' },
    },
    {
      id: 'F19-nested-include-cm',
      options: { rules: ['nested-interactive'], include: '#cm-host' },
    },
    {
      id: 'F19-nested-exclude-diag',
      options: { rules: ['nested-interactive'], exclude: '.diag-pane' },
    },
    {
      id: 'F19-nested-include-diag',
      options: { rules: ['nested-interactive'], include: '.diag-pane' },
    },
    {
      id: 'F19-label-mismatch-exclude-diag',
      options: { rules: ['label-content-name-mismatch'], exclude: '.diag-pane' },
    },
    {
      id: 'F19-label-mismatch-include-diag',
      options: { rules: ['label-content-name-mismatch'], include: '.diag-pane' },
    },
  ];

  for (const scenario of f19ScopeComparisons) {
    test(`${scenario.id}: malformed XML without Search panel`, async ({ page }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      await runScenarioSafely(testInfo, scenario.id, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await runAxeDiagnostic(page, testInfo, scenario.id, monitor, scenario.options);
      });
    });
  }

  for (const ruleId of CRASHING_TARGET_RULES) {
    test(`F19-${ruleId}-legacy-targets: malformed XML without Search (inspect evaluated nodes via legacyMode)`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F19-${ruleId}-legacy-targets`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        const results = await new AxeBuilder({ page })
          .withRules([ruleId])
          .setLegacyMode(true)
          .analyze();
        const summarize = (list: typeof results.passes) =>
          list.flatMap((entry) =>
            entry.nodes.map((n) => ({
              target: n.target,
              relatedCount:
                n.any.reduce((s, c) => s + (c.relatedNodes?.length ?? 0), 0) +
                n.all.reduce((s, c) => s + (c.relatedNodes?.length ?? 0), 0) +
                n.none.reduce((s, c) => s + (c.relatedNodes?.length ?? 0), 0),
            })),
          );
        const payload = {
          label,
          status: 'passed',
          passes: summarize(results.passes),
          violations: summarize(results.violations),
          incomplete: summarize(results.incomplete),
          inapplicableCount: results.inapplicable.length,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        };
        const logLine = `[diag] ${label} status=passed passNodes=${payload.passes.length} violationNodes=${payload.violations.length} incompleteNodes=${payload.incomplete.length} targets=${JSON.stringify(payload.passes.slice(0, 10))} crashes=${monitor.crashCount}`;
        await recordDiagResult(testInfo, label, payload, logLine);
      });
    });

    test(`F19-${ruleId}-runpartial-inpage: axe.runPartial inside page without blankPage/IPC`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F19-${ruleId}-runpartial-inpage`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await page.evaluate(axe.source);
        const summary = await page.evaluate(async (targetRuleId) => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          const partial = await axeApi.runPartial(document, {
            runOnly: { type: 'rule', values: [targetRuleId] },
          });
          const serialized = JSON.stringify(partial);
          return {
            jsonLength: serialized.length,
            resultsCount: partial.results.length,
            framesCount: partial.frames.length,
          };
        }, ruleId);
        const logLine = `[diag] ${label} status=passed jsonLength=${summary.jsonLength} resultsCount=${summary.resultsCount} framesCount=${summary.framesCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          label,
          {
            label,
            status: 'passed',
            ...summary,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
          },
          logLine,
        );
      });
    });

    test(`F19-${ruleId}-runpartial-ipc: axe.runPartial returning full PartialResult over IPC without finishRun`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F19-${ruleId}-runpartial-ipc`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await page.evaluate(axe.source);
        const partial = await page.evaluate(async (targetRuleId) => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          return axeApi.runPartial(document, {
            runOnly: { type: 'rule', values: [targetRuleId] },
          });
        }, ruleId);
        const jsonLength = JSON.stringify(partial).length;
        const logLine = `[diag] ${label} status=passed jsonLength=${jsonLength} resultsCount=${partial.results.length} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          label,
          {
            label,
            status: 'passed',
            jsonLength,
            resultsCount: partial.results.length,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
          },
          logLine,
        );
      });
    });

    test(`F19-${ruleId}-no-selectors: normal AxeBuilder with selectors/ancestry/xpath disabled`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F19-${ruleId}-no-selectors`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await runAxeDiagnostic(page, testInfo, label, monitor, {
          rules: [ruleId],
          runOptions: { selectors: false, ancestry: false, xpath: false },
        });
      });
    });

    test(`F19-${ruleId}-violations-only: normal AxeBuilder with resultTypes=['violations']`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const label = `F19-${ruleId}-violations-only`;
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await page.goto('./?lang=en');
        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.type('<root><broken></root>');
        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await runAxeDiagnostic(page, testInfo, label, monitor, {
          rules: [ruleId],
          runOptions: { resultTypes: ['violations'] },
        });
      });
    });
  }

  test('F20a-normal-stage-trace: step-by-step trace of AxeBuilder normal mode (all WCAG tags)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F20a-normal-stage-trace';
    let lastStage = 'init';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();

      lastStage = 'inject';
      await page.evaluate(axe.source);
      console.log(`[diag] ${label} stage=inject status=ok crashes=${monitor.crashCount}`);

      lastStage = 'getFrameContexts';
      const frameContextsCount = await page.evaluate(
        (tags) => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          const ctx = axeApi.utils.getFrameContexts(document, {
            runOnly: { type: 'tag', values: tags },
          });
          return ctx.length;
        },
        [...WCAG_TAGS],
      );
      console.log(
        `[diag] ${label} stage=getFrameContexts status=ok count=${frameContextsCount} crashes=${monitor.crashCount}`,
      );

      lastStage = 'runPartial-inpage-summary';
      const inpageSummary = await page.evaluate(
        async (tags) => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          const partial = await axeApi.runPartial(document, {
            runOnly: { type: 'tag', values: tags },
          });
          return {
            jsonLength: JSON.stringify(partial).length,
            resultsCount: partial.results.length,
          };
        },
        [...WCAG_TAGS],
      );
      console.log(
        `[diag] ${label} stage=runPartial-inpage-summary status=ok jsonLength=${inpageSummary.jsonLength} resultsCount=${inpageSummary.resultsCount} crashes=${monitor.crashCount}`,
      );

      lastStage = 'runPartial-ipc-return';
      const partial = await page.evaluate(
        async (tags) => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          return axeApi.runPartial(document, {
            runOnly: { type: 'tag', values: tags },
          });
        },
        [...WCAG_TAGS],
      );
      console.log(
        `[diag] ${label} stage=runPartial-ipc-return status=ok resultsCount=${partial.results.length} crashes=${monitor.crashCount}`,
      );

      lastStage = 'blankPage-finishRun';
      const blankPage = await page.context().newPage();
      let finishViolationCount: number;
      try {
        await blankPage.evaluate(axe.source);
        await blankPage.evaluate(() => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          axeApi.configure({
            allowedOrigins: ['<same_origin>'],
            branding: { application: 'playwright' },
          });
        });
        const finished = await blankPage.evaluate(
          async ({ partialJson, tags }) => {
            const axeApi = (window as unknown as { axe: typeof axe }).axe;
            const parsed = JSON.parse(partialJson) as Parameters<typeof axeApi.finishRun>[0];
            return axeApi.finishRun(parsed, { runOnly: { type: 'tag', values: tags } });
          },
          { partialJson: JSON.stringify([partial]), tags: [...WCAG_TAGS] },
        );
        finishViolationCount = finished.violations.length;
      } finally {
        await blankPage.close().catch(() => {});
      }

      const logLine = `[diag] ${label} status=passed lastStage=${lastStage} finishViolationCount=${finishViolationCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          lastStage,
          frameContextsCount,
          inpageSummary,
          finishViolationCount,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    }).catch(() => {});
    console.log(`[diag] ${label} final-lastStage=${lastStage} crashes=${monitor.crashCount}`);
  });

  test('F20b-normal-with-configure: runPartial + finishRun after mainFrame axe.configure', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F20b-normal-with-configure';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.evaluate(axe.source);
      await page.evaluate(() => {
        const axeApi = (window as unknown as { axe: typeof axe }).axe;
        axeApi.configure({
          allowedOrigins: ['<same_origin>'],
          branding: { application: 'playwright' },
        });
      });
      const partial = await page.evaluate(
        async (tags) => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          return axeApi.runPartial(document, {
            runOnly: { type: 'tag', values: tags },
          });
        },
        [...WCAG_TAGS],
      );
      const blankPage = await page.context().newPage();
      let violationCount: number;
      try {
        await blankPage.evaluate(axe.source);
        await blankPage.evaluate(() => {
          const axeApi = (window as unknown as { axe: typeof axe }).axe;
          axeApi.configure({
            allowedOrigins: ['<same_origin>'],
            branding: { application: 'playwright' },
          });
        });
        const results = await blankPage.evaluate(
          async ({ partialJson, tags }) => {
            const axeApi = (window as unknown as { axe: typeof axe }).axe;
            const parsed = JSON.parse(partialJson) as Parameters<typeof axeApi.finishRun>[0];
            return axeApi.finishRun(parsed, { runOnly: { type: 'tag', values: tags } });
          },
          { partialJson: JSON.stringify([partial]), tags: [...WCAG_TAGS] },
        );
        violationCount = results.violations.length;
      } finally {
        await blankPage.close().catch(() => {});
      }
      const logLine = `[diag] ${label} status=passed violationCount=${violationCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          violationCount,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F20c-normal-no-selectors-alltags: normal AxeBuilder (all WCAG tags, selectors/ancestry/xpath false)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F20c-normal-no-selectors-alltags';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await runAxeDiagnostic(page, testInfo, label, monitor, {
        runOptions: { selectors: false, ancestry: false, xpath: false },
      });
    });
  });

  test('F20d-normal-violations-only-alltags: normal AxeBuilder (all WCAG tags, resultTypes violations)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F20d-normal-violations-only-alltags';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await runAxeDiagnostic(page, testInfo, label, monitor, {
        runOptions: { resultTypes: ['violations'] },
      });
    });
  });

  test('F20e-legacy-malformed-search-themes: legacyMode=true across Light/Dark/High-contrast (Test 2 repro)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    await runScenarioSafely(testInfo, 'F20e-setup', monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      for (const theme of THEMES) {
        await page.locator('#theme-select').selectOption(theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await runAxeDiagnostic(page, testInfo, `F20e-legacy-${theme}`, monitor, {
          legacyMode: true,
        });
      }
    });
  });

  test('F20f-legacy-test1-sequence: legacyMode=true across full Test 1 sequence', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F20f-legacy-test1-sequence';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      const editorContent = page.locator('#cm-host .cm-content');
      await expect(editorContent).toBeVisible();
      await runAxeDiagnostic(page, testInfo, `${label}-initial`, monitor, { legacyMode: true });

      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await runAxeDiagnostic(page, testInfo, `${label}-sample`, monitor, { legacyMode: true });

      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      await runAxeDiagnostic(page, testInfo, `${label}-about`, monitor, { legacyMode: true });
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();

      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      await runAxeDiagnostic(page, testInfo, `${label}-save`, monitor, { legacyMode: true });
      await page.keyboard.press('Escape');
      await expect(saveDialog).not.toBeVisible();

      await editorContent.click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      await runAxeDiagnostic(page, testInfo, `${label}-malformed-search`, monitor, {
        legacyMode: true,
      });
    });
  });

  test('F21a-pre-crash-control: healthy sample + Search normal axe before crash trigger', async ({
    page,
    browser,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F21a-pre-crash-control';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      const ok = await runAxeDiagnostic(page, testInfo, label, monitor);
      console.log(
        `[diag] ${label} order-check ok=${ok} browserConnected=${browser.isConnected()} contextPages=${page.context().pages().length}`,
      );
    });
  });

  test('F21b-deliberate-crash-trigger: trigger target-size crash and inspect browser/context state', async ({
    page,
    browser,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F21b-deliberate-crash-trigger';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      const ok = await runAxeDiagnostic(page, testInfo, label, monitor, {
        rules: ['target-size'],
      });
      console.log(
        `[diag] ${label} order-check ok=${ok} browserConnected=${browser.isConnected()} contextPages=${page.context().pages().length} crashes=${monitor.crashCount}`,
      );
    });
  });

  test('F21c-post-crash-next-normal-axe: verify next test immediately after crash (sample + Search normal axe)', async ({
    page,
    browser,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F21c-post-crash-next-normal-axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await page.locator('#search-button').click();
      await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
      const ok = await runAxeDiagnostic(page, testInfo, label, monitor);
      console.log(
        `[diag] ${label} order-check ok=${ok} browserConnected=${browser.isConnected()} contextPages=${page.context().pages().length}`,
      );
    });
  });

  test('F21d-post-crash-next-malformed-no-axe: verify subsequent malformed XML interaction without axe', async ({
    page,
    browser,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F21d-post-crash-next-malformed-no-axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      const firstDiagBtn = page.locator('.diag-list .diag-item-btn').first();
      await expect(firstDiagBtn).toBeVisible();
      await firstDiagBtn.click();
      const caretOffset = await readEditorCaretOffset(page);
      const logLine = `[diag] ${label} status=passed caretOffset=${caretOffset} browserConnected=${browser.isConnected()} contextPages=${page.context().pages().length} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          caretOffset,
          browserConnected: browser.isConnected(),
          contextPages: page.context().pages().length,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F21e-same-page-4-normal-axe-probe: step-by-step probe after 4 normal AxeBuilder calls on same page', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F21e-same-page-4-normal-axe-probe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const preViolationIds = await runTest1PreAxeSequence(page);
      console.log(
        `[diag] ${label} step=after-4-axe contextPages=${page.context().pages().length} crashes=${monitor.crashCount}`,
      );
      await page.waitForTimeout(500);
      console.log(
        `[diag] ${label} step=after-500ms-wait contextPages=${page.context().pages().length} crashes=${monitor.crashCount}`,
      );
      await page.locator('#cm-host .cm-content').click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      console.log(`[diag] ${label} step=after-mod-a crashes=${monitor.crashCount}`);
      await page.keyboard.type('<root><broken></root>');
      console.log(`[diag] ${label} step=after-type-malformed crashes=${monitor.crashCount}`);
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} preAxeViolations=${JSON.stringify(preViolationIds)} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          preViolationIds,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F21f-same-page-4-legacy-axe-probe: Test 1 sequence with legacyMode=true on initial 4 calls', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F21f-same-page-4-legacy-axe-probe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      const editorContent = page.locator('#cm-host .cm-content');
      await expect(editorContent).toBeVisible();
      await new AxeBuilder({ page })
        .withTags([...WCAG_TAGS])
        .setLegacyMode(true)
        .analyze();
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await new AxeBuilder({ page })
        .withTags([...WCAG_TAGS])
        .setLegacyMode(true)
        .analyze();
      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      await new AxeBuilder({ page })
        .withTags([...WCAG_TAGS])
        .setLegacyMode(true)
        .analyze();
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();
      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      await new AxeBuilder({ page })
        .withTags([...WCAG_TAGS])
        .setLegacyMode(true)
        .analyze();
      await page.keyboard.press('Escape');
      await expect(saveDialog).not.toBeVisible();

      await editorContent.click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  const f22Modes: readonly {
    readonly id: string;
    readonly mode: 'none' | 'normal' | 'legacy';
  }[] = [
    { id: 'F22a-state-baseline-no-axe', mode: 'none' },
    { id: 'F22b-state-4-normal-axe', mode: 'normal' },
    { id: 'F22c-state-4-legacy-axe', mode: 'legacy' },
  ];

  for (const cfg of f22Modes) {
    test(`${cfg.id}: capture DOM, Shadow DOM, and Accessibility Tree snapshots across Test 1 steps`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      const snapshots: DomShadowA11ySnapshot[] = [];
      let status: 'passed' | 'crashed' = 'passed';
      let crashMessage = '';

      const recordStep = async (stepName: string): Promise<DomShadowA11ySnapshot> => {
        const snap = await captureDomShadowA11ySnapshot(page, stepName);
        const prev = snapshots[snapshots.length - 1];
        const diff = prev ? diffSnapshots(prev, snap) : {};
        snapshots.push(snap);
        console.log(
          `[diag] ${cfg.id} step=${stepName} lightEls=${snap.lightDom.totalLightElements} shadowEls=${snap.shadowDom.totalShadowElements} shadowStyleAttrs=${snap.shadowDom.shadowStyleAttrCount} lintRanges=${snap.shadowDom.cmLintRangeCount} diagBtns=${snap.lightDom.diagListItemBtnCount} hasAxe=${snap.lightDom.hasWindowAxe} pageAria=${snap.a11yTree.pageAriaHash}(${snap.a11yTree.pageAriaLines}) cmAria=${snap.a11yTree.cmHostAriaHash}(${snap.a11yTree.cmHostAriaLines}) diagAria=${snap.a11yTree.diagPaneAriaHash}(${snap.a11yTree.diagPaneAriaLines}) diff=${JSON.stringify(diff)} crashes=${monitor.crashCount}`,
        );
        return snap;
      };

      const runAxeStep = async (stepTag: string): Promise<void> => {
        if (cfg.mode === 'none') {
          return;
        }
        let builder = new AxeBuilder({ page }).withTags([...WCAG_TAGS]);
        if (cfg.mode === 'legacy') {
          builder = builder.setLegacyMode(true);
        }
        const results = await builder.analyze();
        console.log(
          `[diag] ${cfg.id} axeStep=${stepTag} violations=${results.violations.length} passes=${results.passes.length} crashes=${monitor.crashCount}`,
        );
      };

      try {
        await page.goto('./?lang=en');
        const editorContent = page.locator('#cm-host .cm-content');
        await expect(editorContent).toBeVisible();
        await expect(page.locator('.diag-message')).toContainText(t('en', 'preview.empty'));
        await recordStep('01-initial-before-axe');
        if (cfg.mode !== 'none') {
          await runAxeStep('01-initial');
          await recordStep('01-initial-after-axe');
        }

        await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
        await expect(page.locator('footer.status-bar')).toContainText(
          t('en', 'statusBar.wellFormed'),
        );
        await recordStep('02-sample-before-axe');
        if (cfg.mode !== 'none') {
          await runAxeStep('02-sample');
          await recordStep('02-sample-after-axe');
        }

        await page.locator('#about-button').click();
        const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
        await expect(aboutDialog).toBeVisible();
        await recordStep('03-about-before-axe');
        if (cfg.mode !== 'none') {
          await runAxeStep('03-about');
          await recordStep('03-about-after-axe');
        }
        await page.keyboard.press('Escape');
        await expect(aboutDialog).not.toBeVisible();
        await recordStep('03-about-closed');

        await page.locator('#save-button').click();
        const saveDialog = page.locator('dialog.save-dialog');
        await expect(saveDialog).toBeVisible();
        await expect(page.locator('#save-filename-input')).toBeFocused();
        await recordStep('04-save-before-axe');
        if (cfg.mode !== 'none') {
          await runAxeStep('04-save');
          await recordStep('04-save-after-axe');
        }
        await page.keyboard.press('Escape');
        await expect(saveDialog).not.toBeVisible();
        await recordStep('04-save-closed');

        await editorContent.click();
        const shortcuts = await detectPlatformShortcuts(page);
        await page.keyboard.press(`${shortcuts.mod}+a`);
        await recordStep('05-after-mod-a');

        await page.keyboard.type('<root><broken></root>');
        await recordStep('06-after-type-malformed');

        await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        await expect(page.locator('footer.status-bar')).toContainText(
          t('en', 'statusBar.notWellFormed'),
        );
        await recordStep('07-after-diag-visible');
      } catch (err: unknown) {
        status = 'crashed';
        const raw = err instanceof Error ? err.message : String(err);
        crashMessage = sanitizeSingleLine(raw);
      } finally {
        const logLine = `[diag] ${cfg.id} status=${status} snapshotCount=${snapshots.length} lastStep=${snapshots[snapshots.length - 1]?.step ?? 'none'} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)} message=${JSON.stringify(crashMessage)}`;
        await recordDiagResult(
          testInfo,
          cfg.id,
          {
            label: cfg.id,
            mode: cfg.mode,
            status,
            snapshotCount: snapshots.length,
            snapshots,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
            message: crashMessage,
          },
          logLine,
        );
      }
    });
  }

  for (let k = 0; k <= 4; k++) {
    const label = `F23a-threshold-k${k}`;
    test(`${label}: crash threshold with k=${k} prior normal AxeBuilder calls before Mod+A malformed XML`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      await runScenarioSafely(testInfo, label, monitor, async () => {
        const runAtSteps: readonly [boolean, boolean, boolean, boolean] = [
          k >= 1,
          k >= 2,
          k >= 3,
          k >= 4,
        ];
        const pre = await runTest1ConfigurableSequence(page, { runAtSteps });
        console.log(
          `[diag] ${label} phase=pre-sequence-complete axeStepsRun=${pre.axeStepsRun} crashes=${monitor.crashCount}`,
        );
        const post = await runModAMalformedAndWaitDiag(page, label, monitor);
        const logLine = `[diag] ${label} status=passed k=${k} axeStepsRun=${pre.axeStepsRun} reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          label,
          {
            label,
            status: 'passed',
            k,
            axeStepsRun: pre.axeStepsRun,
            preViolationIds: pre.violationIds,
            ...post,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
          },
          logLine,
        );
      });
    });
  }

  const singleStepDefs: readonly {
    readonly stepNumber: 1 | 2 | 3 | 4;
    readonly stepName: string;
    readonly runAtSteps: readonly [boolean, boolean, boolean, boolean];
  }[] = [
    { stepNumber: 1, stepName: 'initial', runAtSteps: [true, false, false, false] },
    { stepNumber: 2, stepName: 'sample', runAtSteps: [false, true, false, false] },
    { stepNumber: 3, stepName: 'about', runAtSteps: [false, false, true, false] },
    { stepNumber: 4, stepName: 'save', runAtSteps: [false, false, false, true] },
  ];

  for (const def of singleStepDefs) {
    const label = `F23b-single-axe-step${def.stepNumber}-${def.stepName}`;
    test(`${label}: single normal AxeBuilder call ONLY at step ${def.stepNumber} (${def.stepName}) before Mod+A malformed XML`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      await runScenarioSafely(testInfo, label, monitor, async () => {
        const pre = await runTest1ConfigurableSequence(page, { runAtSteps: def.runAtSteps });
        console.log(
          `[diag] ${label} phase=pre-sequence-complete axeStepsRun=${pre.axeStepsRun} crashes=${monitor.crashCount}`,
        );
        const post = await runModAMalformedAndWaitDiag(page, label, monitor);
        const logLine = `[diag] ${label} status=passed stepNumber=${def.stepNumber} stepName=${def.stepName} reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          label,
          {
            label,
            status: 'passed',
            stepNumber: def.stepNumber,
            stepName: def.stepName,
            preViolationIds: pre.violationIds,
            ...post,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
          },
          logLine,
        );
      });
    });
  }

  test('F23c-4axe-all-initial-then-mod-a: 4 normal AxeBuilder calls on initial-empty then Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F23c-4axe-all-initial-then-mod-a';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      for (let i = 1; i <= 4; i++) {
        await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
        console.log(`[diag] ${label} axeRun=${i}/4 crashes=${monitor.crashCount}`);
      }
      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24a-4axe-exclude-cm-then-malformed: Test 1 4 normal AxeBuilder calls excluding #cm-host then Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24a-4axe-exclude-cm-then-malformed';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const pre = await runTest1ConfigurableSequence(page, {
        runAtSteps: [true, true, true, true],
        excludeCmHost: true,
      });
      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed axeStepsRun=${pre.axeStepsRun} reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          axeStepsRun: pre.axeStepsRun,
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24b-4axe-initial-then-type-malformed-no-mod-a: 4 normal AxeBuilder calls on initial-empty then direct malformed XML typing', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24b-4axe-initial-then-type-malformed-no-mod-a';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      for (let i = 1; i <= 4; i++) {
        await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
        console.log(`[diag] ${label} axeRun=${i}/4 crashes=${monitor.crashCount}`);
      }
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24c-4axe-test1-mod-a-wellformed-settled: 4 normal AxeBuilder calls then Mod+A well-formed XML + worker/status settle', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24c-4axe-test1-mod-a-wellformed-settled';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      await page.locator('#cm-host .cm-content').click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><ok/></root>');
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await expect(page.locator('#status-xpath')).toContainText('root');
      await page.waitForTimeout(500);
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24d-4axe-test1-search-panel-themes-no-malformed: 4 normal AxeBuilder calls then CodeMirror Search panel + theme/locale updates on well-formed sample', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24d-4axe-test1-search-panel-themes-no-malformed';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      await page.locator('#search-button').click();
      const searchPanel = page.locator('#cm-host .cm-panel.cm-search');
      await expect(searchPanel).toBeVisible();
      await searchPanel.locator('[name="search"]').fill('root');
      for (const theme of THEMES) {
        await page.locator('#theme-select').selectOption(theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      }
      await page.locator('#locale-select').selectOption('ja');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
      await page.locator('#locale-select').selectOption('en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24e-4axe-test1-light-dom-only-no-cm-edit: 4 normal AxeBuilder calls then theme/locale/dialog DOM updates without CodeMirror edits', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24e-4axe-test1-light-dom-only-no-cm-edit';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      for (const theme of THEMES) {
        await page.locator('#theme-select').selectOption(theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      }
      await page.locator('#locale-select').selectOption('ja');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();
      await page.locator('#locale-select').selectOption('en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await page.waitForTimeout(500);
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24f-4axe-test1-format-undo-redo: 4 normal AxeBuilder calls then Mod+A well-formed Format -> Undo -> Redo (heavy CM DOM updates)', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24f-4axe-test1-format-undo-redo';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      await page.locator('#cm-host .cm-content').click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<doc><child/></doc>');
      await page.locator('#format-button').click();
      await expect
        .poll(async () => (await readShadowEditorDomState(page)).docLength)
        .toBeGreaterThan(19);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(shortcuts.undo);
      await expect.poll(async () => (await readShadowEditorDomState(page)).docLength).toBe(19);
      await page.keyboard.press(shortcuts.redo);
      await expect
        .poll(async () => (await readShadowEditorDomState(page)).docLength)
        .toBeGreaterThan(19);
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F24g-4axe-test1-type-malformed-no-mod-a: 4 normal AxeBuilder calls then insert malformed token in sample without Mod+A', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F24g-4axe-test1-type-malformed-no-mod-a';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<broken>');
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.notWellFormed'),
      );
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  const stage1Cases: readonly {
    readonly stateName: 'initial' | 'sample' | 'about' | 'save';
    readonly legacyMode: boolean;
  }[] = [
    { stateName: 'initial', legacyMode: false },
    { stateName: 'sample', legacyMode: false },
    { stateName: 'about', legacyMode: false },
    { stateName: 'save', legacyMode: false },
    { stateName: 'initial', legacyMode: true },
    { stateName: 'sample', legacyMode: true },
    { stateName: 'about', legacyMode: true },
    { stateName: 'save', legacyMode: true },
  ];

  for (const sc of stage1Cases) {
    const modeLabel = sc.legacyMode ? 'legacy' : 'normal';
    const label = `F25-stage1-${modeLabel}-${sc.stateName}`;
    test(`${label}: compare DOM, accessibility state, ariaSnapshotJSON, and mutations before/after axe`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      await runScenarioSafely(testInfo, label, monitor, async () => {
        await installStage1MutationObserver(page);
        await page.goto('./?lang=en');
        await expect(page.locator('#cm-host .cm-content')).toBeVisible();

        if (sc.stateName === 'sample' || sc.stateName === 'about' || sc.stateName === 'save') {
          await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
          await expect(page.locator('footer.status-bar')).toContainText(
            t('en', 'statusBar.wellFormed'),
          );
        }
        if (sc.stateName === 'about') {
          await page.locator('#about-button').click();
          await expect(page.locator('dialog.about-dialog:not(.save-dialog)')).toBeVisible();
        } else if (sc.stateName === 'save') {
          await page.locator('#save-button').click();
          await expect(page.locator('dialog.save-dialog')).toBeVisible();
          await expect(page.locator('#save-filename-input')).toBeFocused();
        }

        const before = await captureStage1DetailedState(page, 'before-axe');
        await page.evaluate(() => {
          const win = window as unknown as Stage1DiagWindow;
          if (win.__xmlensStage1Mut) {
            win.__xmlensStage1Mut.records = [];
            win.__xmlensStage1Mut.active = true;
          }
        });

        let builder = new AxeBuilder({ page }).withTags([...WCAG_TAGS]);
        if (sc.legacyMode) {
          builder = builder.setLegacyMode(true);
        }
        const results = await builder.analyze();

        const mutationsDuringAxe = await page.evaluate(() => {
          const win = window as unknown as Stage1DiagWindow;
          if (win.__xmlensStage1Mut) {
            win.__xmlensStage1Mut.active = false;
            return win.__xmlensStage1Mut.records;
          }
          return [];
        });
        const after = await captureStage1DetailedState(page, 'after-axe');
        const diff = diffStage1States(before, after);

        const logLine = `[diag] ${label} status=passed violations=${results.violations.length} mutCount=${mutationsDuringAxe.length} diff=${JSON.stringify(diff)} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          label,
          {
            label,
            stateName: sc.stateName,
            legacyMode: sc.legacyMode,
            violations: results.violations.map((v) => v.id),
            before,
            after,
            diff,
            mutationsDuringAxe,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
          },
          logLine,
        );
      });
    });
  }

  const stage2Modes: readonly {
    readonly id: string;
    readonly mode: F26InterceptMode;
  }[] = [
    { id: 'F26a-stage2-baseline-full-dom', mode: 'baseline' },
    { id: 'F26b-stage2-worker-calc-no-dom', mode: 'worker-calc-no-dom' },
    { id: 'F26c-stage2-worker-strip-diags', mode: 'worker-strip-diags' },
    { id: 'F26d-stage2-block-diag-list-only', mode: 'block-diag-list' },
    { id: 'F26e-stage2-block-diag-list-and-live', mode: 'block-diag-list-and-live' },
    { id: 'F26f-stage2-strip-cm-lint-classes', mode: 'strip-cm-lint-classes' },
  ];

  for (const cfg of stage2Modes) {
    test(`${cfg.id}: isolate worker diagnostic computation vs CodeMirror/diag-pane DOM reflection after 4 normal AxeBuilder checks`, async ({
      page,
    }, testInfo) => {
      const monitor = attachFirefoxDiagMonitor(page);
      await runScenarioSafely(testInfo, cfg.id, monitor, async () => {
        await installF26DiagGate(page, cfg.mode);
        await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });

        await page.evaluate(() => {
          const win = window as unknown as F26DiagWindow;
          if (win.__xmlensF26) {
            win.__xmlensF26.active = true;
          }
        });

        await page.locator('#cm-host .cm-content').click();
        const shortcuts = await detectPlatformShortcuts(page);
        await page.keyboard.press(`${shortcuts.mod}+a`);
        await page.keyboard.type('<root><broken></root>');

        await expect
          .poll(async () =>
            page.evaluate(() => {
              const win = window as unknown as F26DiagWindow;
              return (
                win.__xmlensF26?.workerRecords.some((r) => !r.wellFormed && r.diagCount > 0) ??
                false
              );
            }),
          )
          .toBe(true);

        if (cfg.mode === 'baseline' || cfg.mode === 'strip-cm-lint-classes') {
          await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
        }
        await page.waitForTimeout(400);

        const summary = await page.evaluate(() => {
          const win = window as unknown as F26DiagWindow;
          const host = document.getElementById('cm-host');
          const shadow = host?.shadowRoot ?? null;
          return {
            workerRecords: win.__xmlensF26?.workerRecords ?? [],
            blockedDiagListCount: win.__xmlensF26?.blockedDiagListCount ?? 0,
            blockedLiveMsgCount: win.__xmlensF26?.blockedLiveMsgCount ?? 0,
            strippedCmLintCount: win.__xmlensF26?.strippedCmLintCount ?? 0,
            diagItemBtnCount: document.querySelectorAll('.diag-list .diag-item-btn').length,
            diagMessageText: (document.querySelector('.diag-message')?.textContent ?? '').trim(),
            statusBarText: (document.querySelector('footer.status-bar')?.textContent ?? '').trim(),
            cmLintRangeCount: shadow ? shadow.querySelectorAll('.cm-lintRange').length : -1,
            docLength: Number(host?.getAttribute('data-doc-length') ?? '-1'),
          };
        });

        const logLine = `[diag] ${cfg.id} status=passed workerCount=${summary.workerRecords.length} diagBtnCount=${summary.diagItemBtnCount} cmLintRange=${summary.cmLintRangeCount} blockedList=${summary.blockedDiagListCount} blockedLive=${summary.blockedLiveMsgCount} strippedLint=${summary.strippedCmLintCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          cfg.id,
          {
            label: cfg.id,
            mode: cfg.mode,
            status: 'passed',
            ...summary,
            crashes: monitor.crashCount,
            pageErrors: monitor.pageErrors,
          },
          logLine,
        );
      });
    });
  }

  test('F26g-stage2-direct-diag-pane-dom-no-cm-edit: inject .diag-list + .diag-message DOM updates after 4 normal AxeBuilder checks without editing CodeMirror', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F26g-stage2-direct-diag-pane-dom-no-cm-edit';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      await page.evaluate(() => {
        const msg = document.querySelector('.diag-message');
        if (msg) {
          msg.classList.remove('is-valid', 'has-warnings');
          msg.classList.add('is-invalid');
          msg.textContent = '1 error, 0 warnings';
        }
        const container = document.querySelector('.diag-list-container');
        if (container) {
          const list = document.createElement('ul');
          list.className = 'diag-list';
          list.setAttribute('aria-label', 'Diagnostics');
          const item = document.createElement('li');
          item.className = 'diag-item is-error';
          const btn = document.createElement('button');
          btn.className = 'diag-item-btn';
          btn.type = 'button';
          btn.textContent = 'Error Line 1, Column 15 Unexpected close tag';
          item.appendChild(btn);
          const details = document.createElement('details');
          details.className = 'diag-raw-details';
          const summary = document.createElement('summary');
          summary.className = 'diag-raw-summary';
          summary.textContent = 'Raw parser detail';
          const code = document.createElement('code');
          code.className = 'diag-raw-code';
          code.textContent = '1:15: unexpected close tag';
          details.append(summary, code);
          item.appendChild(details);
          list.appendChild(item);
          container.replaceChildren(list);
        }
      });
      await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
      await page.waitForTimeout(400);
      const domState = await readShadowEditorDomState(page);
      const logLine = `[diag] ${label} status=passed docLength=${domState.docLength} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          docLength: domState.docLength,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F27a-stage3-delete-window-axe-after-4axe: delete window.axe and settle before Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27a-stage3-delete-window-axe-after-4axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      const deleted = await page.evaluate(() => {
        const win = window as unknown as { axe?: unknown; partialResults?: unknown };
        const hadAxe = 'axe' in win;
        delete win.axe;
        delete win.partialResults;
        return { hadAxe, hasAxeAfter: 'axe' in win };
      });
      await page.waitForTimeout(500);
      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed deleted=${JSON.stringify(deleted)} reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          deleted,
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F27b-stage3-new-page-same-context-after-4axe: Page 1 runs 4 axe checks, fresh Page 2 runs Mod+A malformed XML without axe', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27b-stage3-new-page-same-context-after-4axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      const page2 = await page.context().newPage();
      const monitor2 = attachFirefoxDiagMonitor(page2);
      try {
        await page2.goto('./?lang=en');
        await page2.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
        await expect(page2.locator('footer.status-bar')).toContainText(
          t('en', 'statusBar.wellFormed'),
        );
        const post = await runModAMalformedAndWaitDiag(page2, label, monitor2);
        const logLine = `[diag] ${label} status=passed reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} page1Crashes=${monitor.crashCount} page2Crashes=${monitor2.crashCount} page2Errors=${JSON.stringify(monitor2.pageErrors)}`;
        await recordDiagResult(
          testInfo,
          label,
          {
            label,
            status: 'passed',
            ...post,
            page1Crashes: monitor.crashCount,
            page2Crashes: monitor2.crashCount,
            page2Errors: monitor2.pageErrors,
          },
          logLine,
        );
      } finally {
        await page2.close().catch(() => {});
      }
    });
  });

  test('F27c-stage3-page-reload-after-4axe: same Page runs 4 axe checks then reloads before Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27c-stage3-page-reload-after-4axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await runTest1ConfigurableSequence(page, { runAtSteps: [true, true, true, true] });
      await page.reload();
      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F27d-stage3-4axe-runpartial-no-blankpage: run axe.runPartial at 4 steps without blankPage/finishRun before Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27d-stage3-4axe-runpartial-no-blankpage';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const runInPagePartial = async (): Promise<number> => {
        await page.evaluate(axe.source);
        return page.evaluate(
          async (tags) => {
            const axeApi = (window as unknown as { axe: typeof axe }).axe;
            const partial = await axeApi.runPartial(document, {
              runOnly: { type: 'tag', values: tags },
            });
            return partial.results.length;
          },
          [...WCAG_TAGS],
        );
      };

      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      const c1 = await runInPagePartial();

      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      const c2 = await runInPagePartial();

      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      const c3 = await runInPagePartial();
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();

      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      const c4 = await runInPagePartial();
      await page.keyboard.press('Escape');
      await expect(saveDialog).not.toBeVisible();

      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed partialCounts=${JSON.stringify([c1, c2, c3, c4])} reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          partialCounts: [c1, c2, c3, c4],
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F27e-stage3-4axe-legacy-plus-blankpage: run legacyMode plus context.newPage() blankPage open/close at 4 steps before Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27e-stage3-4axe-legacy-plus-blankpage';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const runLegacyWithBlankPage = async (): Promise<number> => {
        const res = await new AxeBuilder({ page })
          .withTags([...WCAG_TAGS])
          .setLegacyMode(true)
          .analyze();
        const blankPage = await page.context().newPage();
        try {
          await blankPage.evaluate(axe.source);
        } finally {
          await blankPage.close().catch(() => {});
        }
        return res.violations.length;
      };

      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      await runLegacyWithBlankPage();

      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await runLegacyWithBlankPage();

      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      await runLegacyWithBlankPage();
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();

      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      await runLegacyWithBlankPage();
      await page.keyboard.press('Escape');
      await expect(saveDialog).not.toBeVisible();

      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F27f-stage3-playwright-aria-snapshot-only-no-axe: run Playwright ariaSnapshot + ariaSnapshotJSON at 4 steps without axe before Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27f-stage3-playwright-aria-snapshot-only-no-axe';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      await page.goto('./?lang=en');
      await expect(page.locator('#cm-host .cm-content')).toBeVisible();
      await page.ariaSnapshot({ timeout: 5000 });
      await page.ariaSnapshotJSON({ depth: 6, timeout: 5000 });

      await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t('en', 'statusBar.wellFormed'),
      );
      await page.ariaSnapshot({ timeout: 5000 });
      await page.ariaSnapshotJSON({ depth: 6, timeout: 5000 });

      await page.locator('#about-button').click();
      const aboutDialog = page.locator('dialog.about-dialog:not(.save-dialog)');
      await expect(aboutDialog).toBeVisible();
      await page.ariaSnapshot({ timeout: 5000 });
      await page.ariaSnapshotJSON({ depth: 6, timeout: 5000 });
      await page.keyboard.press('Escape');
      await expect(aboutDialog).not.toBeVisible();

      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      await page.ariaSnapshot({ timeout: 5000 });
      await page.ariaSnapshotJSON({ depth: 6, timeout: 5000 });
      await page.keyboard.press('Escape');
      await expect(saveDialog).not.toBeVisible();

      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });

  test('F27g-stage3-4axe-disable-crashing-rules: Test 1 4 normal AxeBuilder checks with target-size/label-content-name-mismatch/nested-interactive disabled before Mod+A malformed XML', async ({
    page,
  }, testInfo) => {
    const monitor = attachFirefoxDiagMonitor(page);
    const label = 'F27g-stage3-4axe-disable-crashing-rules';
    await runScenarioSafely(testInfo, label, monitor, async () => {
      const pre = await runTest1ConfigurableSequence(page, {
        runAtSteps: [true, true, true, true],
        disabledRules: [...CRASHING_TARGET_RULES],
      });
      const post = await runModAMalformedAndWaitDiag(page, label, monitor);
      const logLine = `[diag] ${label} status=passed axeStepsRun=${pre.axeStepsRun} reachedPhase=${post.reachedPhase} docLength=${post.docLength} diagBtnCount=${post.diagBtnCount} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
      await recordDiagResult(
        testInfo,
        label,
        {
          label,
          status: 'passed',
          axeStepsRun: pre.axeStepsRun,
          ...post,
          crashes: monitor.crashCount,
          pageErrors: monitor.pageErrors,
        },
        logLine,
      );
    });
  });
});
