import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  readEditorCaretOffset,
  readShadowEditorDomState,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens Statistics panel (${locale})`, () => {
    test('switches side tabs, lazily renders summary and tables, toggles top-20 limit, jumps on hotspots, and handles invalid XML', async ({
      page,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      const diagTab = page.locator('#side-tab-diagnostics');
      const outlineTab = page.locator('#side-tab-outline');
      const statsTab = page.locator('#side-tab-stats');
      const diagPanel = page.locator('#diagnostics-tabpanel');
      const outlinePanel = page.locator('#outline-tabpanel');
      const statsPanel = page.locator('#stats-tabpanel');

      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(statsTab).toHaveAttribute('aria-selected', 'false');
      await expect(diagPanel).toBeVisible();
      await expect(statsPanel).toBeHidden();

      // Switch to Statistics via keyboard (ArrowRight x2 -> #side-tab-stats) while empty
      await diagTab.focus();
      await page.keyboard.press('ArrowRight');
      await expect(outlineTab).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(statsTab).toBeFocused();
      await expect(statsTab).toHaveAttribute('aria-selected', 'true');
      await expect(statsPanel).toBeVisible();
      await expect(diagPanel).toBeHidden();
      await expect(outlinePanel).toBeHidden();
      await expect(statsPanel.locator('.stats-status')).toContainText(t(locale, 'stats.empty'));

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:stats-empty`);
      }

      // Keyboard navigation across side tabs (ArrowLeft -> Outline, Home -> Diagnostics)
      await statsTab.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(outlineTab).toBeFocused();
      await expect(outlineTab).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Home');
      await expect(diagTab).toBeFocused();
      await expect(diagTab).toHaveAttribute('aria-selected', 'true');

      // Load sample XML while Diagnostics tab is active, then open Statistics
      await page.getByRole('button', { name: t(locale, 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      await statsTab.click();
      await expect(statsPanel).toBeVisible();

      const summarySection = statsPanel.locator('.stats-summary-section');
      await expect(summarySection).toBeVisible();
      await expect(summarySection.locator('.stats-summary-item')).toHaveCount(8);

      const elementFreqTable = statsPanel.getByRole('table', {
        name: t(locale, 'stats.tables.elementFreq.caption'),
      });
      const attrFreqTable = statsPanel.getByRole('table', {
        name: t(locale, 'stats.tables.attributeFreq.caption'),
      });
      const depthTable = statsPanel.getByRole('table', {
        name: t(locale, 'stats.tables.depthHistogram.caption'),
      });
      const namespacesTable = statsPanel.getByRole('table', {
        name: t(locale, 'stats.tables.namespaces.caption'),
      });
      const hotspotsTable = statsPanel.getByRole('table', {
        name: t(locale, 'stats.tables.hotspots.caption'),
      });

      await expect(elementFreqTable).toBeVisible();
      await expect(attrFreqTable).toBeVisible();
      await expect(depthTable).toBeVisible();
      await expect(namespacesTable).toBeVisible();
      await expect(hotspotsTable).toBeVisible();

      await expect(elementFreqTable.locator('tbody tr')).toHaveCount(12);
      await expect(attrFreqTable.locator('tbody tr')).toHaveCount(4);
      await expect(depthTable.locator('tbody tr')).toHaveCount(7);
      await expect(namespacesTable.locator('tbody tr')).toHaveCount(1);
      await expect(hotspotsTable.locator('tbody tr')).toHaveCount(10);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:stats-sample`);
      }

      // Click second hotspot button (<act>) -> moves editor caret to its startOffset and focuses editor
      const secondHotspotBtn = hotspotsTable.locator('.stats-hotspot-btn').nth(1);
      const secondOffset = Number(await secondHotspotBtn.getAttribute('data-start-offset'));
      expect(secondOffset).toBeGreaterThan(0);
      await secondHotspotBtn.click();

      await expect.poll(() => readEditorCaretOffset(page)).toBe(secondOffset);
      const shadowStateAfterClick = await readShadowEditorDomState(page);
      expect(shadowStateAfterClick.activeInsideContent).toBe(true);

      // Keyboard Enter on third hotspot button (<body>) -> moves caret to a different offset
      const thirdHotspotBtn = hotspotsTable.locator('.stats-hotspot-btn').nth(2);
      const thirdOffset = Number(await thirdHotspotBtn.getAttribute('data-start-offset'));
      expect(thirdOffset).not.toBe(secondOffset);
      await thirdHotspotBtn.focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => readEditorCaretOffset(page)).toBe(thirdOffset);

      // Enter XML with >20 distinct elements to verify top-20 cap and "Show all" toggle
      const editorContent = page.locator('#cm-host .cm-content');
      await editorContent.click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      const manyTags =
        '<r><a1/><a2/><a3/><a4/><a5/><a6/><a7/><a8/><a9/><b0/><b1/><b2/><b3/><b4/><b5/><b6/><b7/><b8/><b9/><c0/><c1/></r>';
      await page.keyboard.type(manyTags);

      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );
      await expect(elementFreqTable.locator('tbody tr')).toHaveCount(20);
      const toggleBtn = statsPanel
        .locator('.stats-table-section')
        .first()
        .locator('.stats-toggle-btn');
      await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
      await expect(elementFreqTable.locator('tbody tr')).toHaveCount(22);
      await toggleBtn.click();
      await expect(elementFreqTable.locator('tbody tr')).toHaveCount(20);

      // Typing malformed XML renders not-well-formed state in Statistics
      await editorContent.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');

      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.notWellFormed'),
      );
      await expect(statsPanel.locator('.stats-status.is-invalid')).toContainText(
        t(locale, 'stats.notWellFormed'),
      );
      await expect(statsPanel.locator('table')).toHaveCount(0);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:stats-malformed`);
      }

      // Switching back to Diagnostics preserves diagnostic list and message; Outline shows invalid state too
      await diagTab.click();
      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(diagPanel.locator('.diag-message')).toBeVisible();
      await expect(diagPanel.locator('.diag-list .diag-item-btn').first()).toBeVisible();

      await outlineTab.click();
      await expect(outlinePanel.locator('.outline-status.is-invalid')).toContainText(
        t(locale, 'outline.notWellFormed'),
      );

      await assertCleanPage(collectors);
    });
  });
}
