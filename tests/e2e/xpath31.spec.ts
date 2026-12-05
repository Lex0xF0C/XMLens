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

const DOC =
  '<lib xmlns="urn:lib"><book id="b1" n="3"><title>One</title></book><book id="b2" n="4"><title>日本語</title></book></lib>';

for (const locale of LOCALES) {
  test.describe(`XMLens XPath 3.1 (${locale})`, () => {
    test('evaluates XPath 3.1 sequences, scalars, maps, and errors', async ({
      page,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.insertText(DOC);
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );
      await page.locator('#side-tab-xpath').click();
      const panel = page.locator('#xpath-tabpanel');
      await page.locator('#xpath-language-select').selectOption('3.1');
      await page.locator('#xpath-tabpanel summary').first().click();
      await page.locator('#xpath-namespaces').fill('l=urn:lib');
      const input = page.locator('#xpath-expression');

      // A scalar from 3.1-only syntax (simple map operator and a cast).
      await input.fill('sum(//l:book ! xs:integer(@n))');
      await page.locator('#xpath-run-button').click();
      await expect(panel.locator('.xpath-scalar')).toHaveText('7');

      // A multi-item sequence of strings.
      await input.fill('for $b in //l:book return string($b/@id)');
      await page.locator('#xpath-run-button').click();
      await expect(panel.locator('.xpath-result-item')).toHaveCount(2);
      await expect(panel.locator('.xpath-status')).toContainText(
        t(locale, 'xpath.status.sequence', { count: 2 }),
      );

      // Maps are shown as text.
      await input.fill('map { "books": count(//l:book) }');
      await page.locator('#xpath-run-button').click();
      await expect(panel.locator('.xpath-result-preview')).toHaveText('{"books":2}');

      // Node results still navigate to the source.
      await input.fill('//l:book[@id="b2"]/l:title');
      await page.locator('#xpath-run-button').click();
      const rows = panel.locator('.xpath-result-btn');
      await expect(rows).toHaveCount(1);
      await rows.first().click();
      await expect.poll(() => readEditorCaretOffset(page)).toBeGreaterThan(0);
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:xpath31-results`);
      }

      // Errors are localized and keep the engine message in the detail area.
      await input.fill('//l:book[');
      await page.locator('#xpath-run-button').click();
      await expect(panel.locator('.xpath-status')).toContainText(
        t(locale, 'xpath.error.XPATH_SYNTAX'),
      );
      await expect(panel.locator('.xpath-error-pre')).toContainText('XPST0003');
      await assertCleanPage(collectors);
    });
  });
}
