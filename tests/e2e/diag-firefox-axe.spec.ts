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
});
