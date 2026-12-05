import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens repair report (${locale})`, () => {
    test('offers copy/save only when there are errors and exports a localized report', async ({
      page,
      context,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      if (browserName === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      }
      await page.goto(`./?lang=${locale}`);

      const bar = page.locator('.repair-bar');
      await expect(bar).toBeHidden();

      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.type('<root><broken></root>');
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.notWellFormed'),
      );
      await expect(bar).toBeVisible();
      await expect(page.locator('#repair-copy')).toHaveText(t(locale, 'repair.copy'));
      await expect(page.locator('#repair-save')).toHaveText(t(locale, 'repair.save'));
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:repair-bar`);
      }

      if (browserName === 'chromium') {
        await page.locator('#repair-copy').click();
        await expect(page.locator('#repair-status')).toHaveText(t(locale, 'repair.copied'));
        const text = await page.evaluate(() => navigator.clipboard.readText());
        expect(text).toContain(t(locale, 'repair.title'));
        expect(text).toContain(t(locale, 'repair.source.parser'));
        expect(text).toContain(t(locale, 'repair.instruction'));
        expect(text).toMatch(/1\. \[/);
      }

      const downloadPromise = page.waitForEvent('download');
      await page.locator('#repair-save').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/repair-report\.txt$/);
      await expect(page.locator('#repair-status')).toHaveText(t(locale, 'repair.saved'));

      // Fixing the document hides the controls again.
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('<root/>');
      await expect(page.locator('.diag-item')).toHaveCount(0);
      await expect(bar).toBeHidden();
      await assertCleanPage(collectors);
    });
  });
}
