import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { t } from './helpers';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const THEMES = ['light', 'dark', 'high-contrast'] as const;

async function runAxeDiagnostic(
  page: Page,
  testInfo: TestInfo,
  label: string,
  disabledRules?: readonly string[],
): Promise<void> {
  try {
    let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
    if (disabledRules && disabledRules.length > 0) {
      builder = builder.disableRules([...disabledRules]);
    }
    const results = await builder.analyze();
    const summary = `violations=${results.violations.length}, passes=${results.passes.length}`;
    console.log(`[diag] ${label} passed: ${summary}`);
    await testInfo.attach(`${label}.json`, {
      body: JSON.stringify(
        {
          label,
          status: 'passed',
          violationCount: results.violations.length,
          violationIds: results.violations.map((v) => v.id),
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`[diag] ${label} crashed: ${message}`);
    await testInfo.attach(`${label}.json`, {
      body: JSON.stringify({ label, status: 'crashed', message }, null, 2),
      contentType: 'application/json',
    });
  }
}

test.describe('Diagnostic: Firefox AxeBuilder crash isolation', () => {
  test.skip(({ browserName }) => browserName !== 'firefox', 'Firefox-only diagnostic spec');

  test('F1: initial empty page axe (all WCAG 2.2 AA tags)', async ({ page }, testInfo) => {
    await page.goto('./?lang=en');
    await expect(page.locator('#cm-host .cm-content')).toBeVisible();
    await runAxeDiagnostic(page, testInfo, 'F1-initial-empty');
  });

  test('F2: sample loaded axe', async ({ page }, testInfo) => {
    await page.goto('./?lang=en');
    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));
    await runAxeDiagnostic(page, testInfo, 'F2-sample-loaded');
  });

  test('F3: About dialog open axe', async ({ page }, testInfo) => {
    await page.goto('./?lang=en');
    await page.locator('#about-button').click();
    await expect(page.locator('dialog.about-dialog:not(.save-dialog)')).toBeVisible();
    await runAxeDiagnostic(page, testInfo, 'F3-about-dialog');
  });

  test('F4: malformed XML + Search panel open axe (all rules)', async ({ page }, testInfo) => {
    await page.goto('./?lang=en');
    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.type('<root><broken></root>');
    await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
    await page.locator('#search-button').click();
    await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
    await runAxeDiagnostic(page, testInfo, 'F4-malformed-search-all-rules');
  });

  test('F5: malformed XML + Search panel open axe (color-contrast disabled)', async ({
    page,
  }, testInfo) => {
    await page.goto('./?lang=en');
    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.type('<root><broken></root>');
    await expect(page.locator('.diag-list .diag-item-btn').first()).toBeVisible();
    await page.locator('#search-button').click();
    await expect(page.locator('#cm-host .cm-panel.cm-search')).toBeVisible();
    await runAxeDiagnostic(page, testInfo, 'F5-malformed-search-no-color-contrast', [
      'color-contrast',
    ]);
  });

  test('F6: malformed XML + Search panel sequential Light -> Dark -> High contrast axe', async ({
    page,
  }, testInfo) => {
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
      try {
        await page.locator('#theme-select').selectOption(theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.log(`[diag] F6[${index + 1}/${theme}] setup crashed: ${message}`);
        continue;
      }
      await runAxeDiagnostic(page, testInfo, `F6[${index + 1}/${theme}]`);
    }
  });
});
