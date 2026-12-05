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
  test.describe(`XMLens Treemap view (${locale})`, () => {
    test('switches side tabs, renders SVG treemap and fallback table, navigates by keyboard, syncs caret, exports SVG, and handles invalid XML', async ({
      page,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      const diagTab = page.locator('#side-tab-diagnostics');
      const statsTab = page.locator('#side-tab-stats');
      const treemapTab = page.locator('#side-tab-treemap');
      const diagPanel = page.locator('#diagnostics-tabpanel');
      const treemapPanel = page.locator('#treemap-tabpanel');

      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(treemapTab).toHaveAttribute('aria-selected', 'false');
      await expect(diagPanel).toBeVisible();
      await expect(treemapPanel).toBeHidden();

      // Switch to Treemap via keyboard (End -> #side-tab-treemap) while empty
      await diagTab.focus();
      await page.keyboard.press('End');
      await expect(page.locator('#side-tab-xpath')).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(treemapTab).toBeFocused();
      await expect(treemapTab).toHaveAttribute('aria-selected', 'true');
      await expect(treemapPanel).toBeVisible();
      await expect(diagPanel).toBeHidden();
      await expect(treemapPanel.locator('.treemap-status')).toContainText(
        t(locale, 'treemap.empty'),
      );

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:treemap-empty`);
      }

      // Keyboard navigation back to Statistics (ArrowLeft) and Diagnostics (Home)
      await treemapTab.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(statsTab).toBeFocused();
      await expect(statsTab).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Home');
      await expect(diagTab).toBeFocused();
      await expect(diagTab).toHaveAttribute('aria-selected', 'true');

      // Load sample XML while Diagnostics is active, then open Treemap
      await page.getByRole('button', { name: t(locale, 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      await treemapTab.click();
      await expect(treemapPanel).toBeVisible();

      const svgCanvas = treemapPanel.locator('svg.treemap-svg');
      await expect(svgCanvas).toBeVisible();
      const tiles = svgCanvas.locator('.treemap-tile[role="button"]');
      const tileCount = await tiles.count();
      expect(tileCount).toBeGreaterThan(2);

      const fallbackTable = treemapPanel.locator('#treemap-regions-table');
      await expect(fallbackTable).toBeVisible();
      await expect(fallbackTable.locator('tbody tr')).toHaveCount(tileCount);

      const exportSvgBtn = treemapPanel.locator('#treemap-export-svg');
      const exportPngBtn = treemapPanel.locator('#treemap-export-png');
      await expect(exportSvgBtn).toBeVisible();
      await expect(exportPngBtn).toBeVisible();

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:treemap-sample`);
      }

      // Keyboard roving tabindex across SVG tiles and Enter jump to editor offset
      const firstTile = tiles.first();
      await firstTile.focus();
      await expect(firstTile).toBeFocused();
      await page.keyboard.press('ArrowRight');
      const secondTile = tiles.nth(1);
      await expect(secondTile).toBeFocused();
      const secondTileOffset = Number(await secondTile.getAttribute('data-start-offset'));
      expect(secondTileOffset).toBeGreaterThan(0);

      await page.keyboard.press('Enter');
      await expect.poll(() => readEditorCaretOffset(page)).toBe(secondTileOffset);
      const shadowAfterTileEnter = await readShadowEditorDomState(page);
      expect(shadowAfterTileEnter.activeInsideContent).toBe(true);

      // Clicking a fallback table jump button moves editor caret to that region
      const firstTableBtn = fallbackTable.locator('.treemap-table-btn').first();
      const firstTileOffset = Number(await firstTableBtn.getAttribute('data-start-offset'));
      await firstTableBtn.click();
      await expect.poll(() => readEditorCaretOffset(page)).toBe(firstTileOffset);

      // Moving caret in editor syncs selection in Treemap without stealing editor focus
      const pLine = page.locator('#cm-host .cm-line', { hasText: '<p>' }).first();
      await pLine.click();
      await page.keyboard.press('Home');
      for (let i = 0; i < 16; i += 1) {
        await page.keyboard.press('ArrowRight');
      }
      await expect(svgCanvas.locator('.treemap-tile.is-selected')).toHaveCount(1);
      const shadowDuringCaretSync = await readShadowEditorDomState(page);
      expect(shadowDuringCaretSync.activeInsideContent).toBe(true);

      // Trigger SVG export download cleanly with zero CSP/network/console errors
      const downloadPromise = page.waitForEvent('download');
      await exportSvgBtn.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/-treemap\.svg$/);

      // Typing malformed XML renders not-well-formed state in Treemap
      const editorContent = page.locator('#cm-host .cm-content');
      await editorContent.click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');

      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.notWellFormed'),
      );
      await expect(treemapPanel.locator('.treemap-status.is-invalid')).toContainText(
        t(locale, 'treemap.notWellFormed'),
      );
      await expect(svgCanvas).toHaveCount(0);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:treemap-malformed`);
      }

      // Switching back to Diagnostics preserves diagnostic list and message
      await diagTab.click();
      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(diagPanel.locator('.diag-message')).toBeVisible();
      await expect(diagPanel.locator('.diag-list .diag-item-btn').first()).toBeVisible();

      await assertCleanPage(collectors);
    });
  });
}
