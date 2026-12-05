import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  expectNoAxeViolations,
  readEditorCaretOffset,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens XML comparison (${locale})`, () => {
    test('compares the active document with another tab and jumps to a difference', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval (see xsd.spec.ts)',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      // Only one tab: the dialog explains it and disables the action.
      await page.locator('#diff-button').click();
      const dialog = page.locator('dialog#diff-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.locator('#diff-run')).toBeDisabled();
      await expectNoAxeViolations(page, `${locale}:diff-dialog-empty`);
      await page.locator('#diff-close').click();
      await expect(page.locator('#diff-button')).toBeFocused();

      // Tab 1: the "other" document; tab 2 (active): the one that is compared.
      const editor = page.locator('#cm-host .cm-content');
      await editor.click();
      await page.keyboard.insertText('<r><i>a</i><i>b</i></r>');
      await page.locator('#new-tab-button').click();
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.insertText('<r z="1"><i>a</i><i>x</i></r>');

      await page.locator('#diff-button').click();
      await expect(page.locator('#diff-run')).toBeEnabled();
      await page.locator('#diff-run').click();
      await expect(page.locator('#diff-dialog-status')).toContainText(
        t(locale, 'diff.result.count', { count: 2 }),
      );
      await expect(page.locator('#diff-results .diff-item')).toHaveCount(2);
      await expectNoAxeViolations(page, `${locale}:diff-results`);

      // Jump to the changed text: the caret lands inside the active document.
      await page.locator('#diff-results .diff-item', { hasText: '/r[1]/i[2]' }).click();
      await expect(dialog).not.toBeVisible();
      await expect.poll(() => readEditorCaretOffset(page)).toBeGreaterThan(0);

      // Identical documents report no differences.
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText('<r><i>a</i>\n<i>b</i></r>');
      await page.locator('#diff-button').click();
      await page.locator('#diff-run').click();
      await expect(page.locator('#diff-dialog-status')).toContainText(
        t(locale, 'diff.result.equal'),
      );
      await assertCleanPage(collectors);
    });
  });
}
