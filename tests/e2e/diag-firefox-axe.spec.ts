import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import playwrightPkg from '@playwright/test/package.json' with { type: 'json' };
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
    const logLine = `[diag] ${label} status=passed violations=${results.violations.length} violationIds=${JSON.stringify(violationIds)} passes=${results.passes.length} crashes=${monitor.crashCount} pageErrors=${JSON.stringify(monitor.pageErrors)}`;
    await recordDiagResult(
      testInfo,
      label,
      {
        label,
        status: 'passed',
        violationCount: results.violations.length,
        violationIds,
        passesCount: results.passes.length,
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
});
