import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { detectPlatformShortcuts, readEditorText, readShadowEditorDomState, t } from './helpers';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;
const THEMES = ['light', 'dark', 'high-contrast'] as const;

interface FirefoxDiagMonitor {
  crashCount: number;
  readonly pageErrors: string[];
}

interface AxeDiagnosticOptions {
  readonly tags?: readonly string[];
  readonly disabledRules?: readonly string[];
  readonly include?: string;
  readonly exclude?: string;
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
    let builder = new AxeBuilder({ page }).withTags([...(options?.tags ?? WCAG_TAGS)]);
    if (options?.disabledRules && options.disabledRules.length > 0) {
      builder = builder.disableRules([...options.disabledRules]);
    }
    if (options?.include) {
      builder = builder.include(options.include);
    }
    if (options?.exclude) {
      builder = builder.exclude(options.exclude);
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
});
