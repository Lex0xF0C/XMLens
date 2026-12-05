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
  '<lib xmlns="urn:lib"><book id="b1"><title>One</title></book><book id="b2"><title>日本語</title></book></lib>';

for (const locale of LOCALES) {
  test.describe(`XMLens XPath panel (${locale})`, () => {
    test('evaluates XPath 1.0, lists results, and navigates to the source', async ({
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

      const tab = page.locator('#side-tab-xpath');
      const panel = page.locator('#xpath-tabpanel');
      await expect(tab).toHaveText(t(locale, 'sideTabs.xpath'));
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(panel).toBeVisible();
      await expect(panel.locator('.xpath-status')).toContainText(t(locale, 'xpath.status.idle'));

      // Unprefixed names never match namespaced nodes in XPath 1.0.
      const input = page.locator('#xpath-expression');
      await input.fill('count(//book)');
      await input.press('Enter');
      await expect(panel.locator('.xpath-scalar')).toHaveText('0');

      // Bind the default namespace and select nodes.
      await page.locator('#xpath-tabpanel summary').first().click();
      await page.locator('#xpath-namespaces').fill('l=urn:lib');
      await input.fill('//l:book[@id="b2"]/l:title');
      await page.locator('#xpath-run-button').click();
      const rows = panel.locator('.xpath-result-btn');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText('日本語');
      await expect(panel.locator('.xpath-status')).toContainText(
        t(locale, 'xpath.status.nodeset', { count: 1 }),
      );
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:xpath-results`);
      }

      // Clicking a result selects its source range in the editor.
      await rows.first().click();
      const caret = await readEditorCaretOffset(page);
      expect(caret).toBe(DOC.indexOf('<title>日本語</title>'));

      // Errors are localized with a collapsible engine detail.
      await tab.click();
      await input.fill('//l:book[');
      await input.press('Enter');
      await expect(panel.locator('.xpath-status')).toContainText(
        t(locale, 'xpath.error.XPATH_SYNTAX_AT', { position: 10 }),
      );
      await expect(panel.locator('.xpath-error-detail')).toBeVisible();
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:xpath-error`);
      }

      await input.fill('//zz:book');
      await input.press('Enter');
      await expect(panel.locator('.xpath-status')).toContainText(
        t(locale, 'xpath.error.XPATH_UNBOUND_PREFIX'),
      );

      // Keyboard: ArrowRight from the XPath tab wraps to the first tab.
      await tab.focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('#side-tab-diagnostics')).toBeFocused();

      await assertCleanPage(collectors);
    });

    test('reports documents that are not well-formed and stale results', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#side-tab-xpath').click();
      const status = page.locator('#xpath-tabpanel .xpath-status');

      await page.locator('#xpath-expression').fill('/*');
      await page.locator('#xpath-expression').press('Enter');
      await expect(status).toContainText(t(locale, 'xpath.status.emptyDocument'));

      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.insertText('<a><b>');
      await page.locator('#xpath-expression').press('Enter');
      await expect(status).toContainText(t(locale, 'xpath.status.notWellFormed'));

      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText('<a><b/></a>');
      await page.locator('#xpath-expression').press('Enter');
      const row = page.locator('#xpath-tabpanel .xpath-result-btn');
      await expect(row).toHaveCount(1);

      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.insertText('<!-- x -->');
      await row.first().click();
      await expect(status).toContainText(t(locale, 'xpath.status.stale'));

      await assertCleanPage(collectors);
    });
  });
}
