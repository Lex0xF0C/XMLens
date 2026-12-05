import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  detectPlatformShortcuts,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  readEditorCaretOffset,
  readShadowEditorDomState,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens Outline tree view (${locale})`, () => {
    test('switches side tabs, renders ARIA tree, navigates by keyboard, syncs caret, and handles invalid XML', async ({
      page,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      const diagTab = page.locator('#side-tab-diagnostics');
      const outlineTab = page.locator('#side-tab-outline');
      const diagPanel = page.locator('#diagnostics-tabpanel');
      const outlinePanel = page.locator('#outline-tabpanel');

      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(outlineTab).toHaveAttribute('aria-selected', 'false');
      await expect(diagPanel).toBeVisible();
      await expect(outlinePanel).toBeHidden();

      // Switch to Outline while empty
      await outlineTab.click();
      await expect(outlineTab).toHaveAttribute('aria-selected', 'true');
      await expect(outlinePanel).toBeVisible();
      await expect(diagPanel).toBeHidden();
      await expect(outlinePanel.locator('.outline-status')).toContainText(
        t(locale, 'outline.empty'),
      );

      // Switch back to Diagnostics via keyboard (ArrowLeft)
      await outlineTab.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(diagTab).toBeFocused();
      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(diagPanel).toBeVisible();

      // Load sample XML and open Outline
      await page.getByRole('button', { name: t(locale, 'toolbar.loadSample') }).click();
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      await outlineTab.click();
      const tree = outlinePanel.getByRole('tree', { name: t(locale, 'outline.treeLabel') });
      await expect(tree).toBeVisible();

      // Root <akomaNtoso> expanded, <act> collapsed initially (flat WAI-ARIA tree)
      const treeItems = tree.locator(':scope > [role="treeitem"]');
      await expect(treeItems).toHaveCount(2);
      await expect(tree.locator('[role="group"]')).toHaveCount(0);

      const rootItem = tree.locator('[data-node-id="0"]');
      const actItem = tree.locator('[data-node-id="1"]');
      await expect(rootItem).toHaveAttribute('aria-expanded', 'true');
      await expect(rootItem).toHaveAttribute('aria-level', '1');
      await expect(actItem).toHaveAttribute('aria-expanded', 'false');
      await expect(actItem).toHaveAttribute('aria-level', '2');

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:outline-sample`);
      }

      // Keyboard navigation in ARIA tree: Down, Right (expand + enter child), Left (ascend + collapse), End, Home
      await rootItem.focus();
      await page.keyboard.press('ArrowDown');
      await expect(actItem).toBeFocused();
      await expect(actItem).toHaveAttribute('aria-selected', 'true');

      await page.keyboard.press('ArrowRight');
      await expect(actItem).toHaveAttribute('aria-expanded', 'true');
      await expect(treeItems).toHaveCount(4);
      await expect(tree.locator('[role="group"]')).toHaveCount(0);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:outline-expanded`);
      }

      await page.keyboard.press('ArrowRight');
      const metaItem = tree.locator('[data-node-id="2"]');
      await expect(metaItem).toBeFocused();
      await expect(metaItem).toHaveAttribute('aria-level', '3');
      await expect(metaItem).toHaveAttribute('aria-setsize', '2');
      await expect(metaItem).toHaveAttribute('aria-posinset', '1');

      await page.keyboard.press('ArrowRight');
      await expect(metaItem).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('ArrowLeft');
      await expect(metaItem).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('ArrowLeft');
      await expect(actItem).toBeFocused();

      await page.keyboard.press('End');
      const bodyItem = treeItems.last();
      await expect(bodyItem).toBeFocused();
      await expect(bodyItem).toContainText('body');

      await page.keyboard.press('Home');
      await expect(rootItem).toBeFocused();

      // Enter on <meta> jumps editor caret and moves focus to editor
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(metaItem).toBeFocused();
      const metaOffset = Number(await metaItem.getAttribute('data-start-offset'));
      await page.keyboard.press('Enter');

      await expect.poll(() => readEditorCaretOffset(page)).toBe(metaOffset);
      const shadowStateAfterJump = await readShadowEditorDomState(page);
      expect(shadowStateAfterJump.activeInsideContent).toBe(true);
      await expect(metaItem).toHaveAttribute('aria-selected', 'true');

      // Moving caret in editor onto <p> auto-expands ancestors and selects <p> in Outline
      const pLine = page.locator('#cm-host .cm-line', { hasText: '<p>' }).first();
      await pLine.click();
      await page.keyboard.press('Home');
      for (let i = 0; i < 16; i += 1) {
        await page.keyboard.press('ArrowRight');
      }
      const selectedTreeItem = tree.locator('[role="treeitem"][aria-selected="true"]');
      await expect(selectedTreeItem).toContainText('p');

      // Clicking a visible node row jumps caret back to that element
      await metaItem.locator('> .outline-row').click();
      await expect.poll(() => readEditorCaretOffset(page)).toBe(metaOffset);

      // Typing malformed XML renders not-well-formed state in Outline
      const editorContent = page.locator('#cm-host .cm-content');
      await editorContent.click();
      const shortcuts = await detectPlatformShortcuts(page);
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.type('<root><broken></root>');

      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.notWellFormed'),
      );
      await expect(outlinePanel.locator('.outline-status.is-invalid')).toContainText(
        t(locale, 'outline.notWellFormed'),
      );
      await expect(tree).toHaveCount(0);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:outline-malformed`);
      }

      // Switching back to Diagnostics preserves diagnostic list and message
      await diagTab.click();
      await expect(diagTab).toHaveAttribute('aria-selected', 'true');
      await expect(diagPanel.locator('.diag-message')).toBeVisible();
      await expect(diagPanel.locator('.diag-list .diag-item-btn').first()).toBeVisible();

      await assertCleanPage(collectors);
    });

    test('virtualizes large outlines (> 500 visible rows) while keeping WAI-ARIA tree, roving focus during manual scroll, keyboard nav, and caret sync', async ({
      page,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      const totalItems = 2500;
      const longTagName = 'veryLongElementNameForEllipsisCheckInVirtualizedOutlineTree';
      const xmlLines = ['<catalog xmlns="urn:example">'];
      for (let i = 1; i <= totalItems; i += 1) {
        if (i === 1) {
          xmlLines.push(`  <${longTagName}>target-1</${longTagName}>`);
        } else {
          xmlLines.push(`  <item n="${i}">target-${i}</item>`);
        }
      }
      xmlLines.push('</catalog>');
      const largeXml = xmlLines.join('\n');

      await page
        .locator('input.hidden-file-input')
        .setInputFiles(buildInputFilePayload('virtual-outline.xml', encodeUtf8Bytes(largeXml)));

      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      const outlineTab = page.locator('#side-tab-outline');
      const outlinePanel = page.locator('#outline-tabpanel');
      await outlineTab.click();
      await expect(outlinePanel).toBeVisible();

      const tree = outlinePanel.getByRole('tree', { name: t(locale, 'outline.treeLabel') });
      await expect(tree).toBeVisible();
      await expect(tree).toHaveClass(/is-virtualized/);
      await expect(tree.locator('[role="group"]')).toHaveCount(0);
      await expect(tree.locator(':scope > :not([role="treeitem"])')).toHaveCount(0);

      const treeItems = tree.locator(':scope > [role="treeitem"]');
      await expect.poll(() => treeItems.count()).toBeGreaterThan(0);
      await expect.poll(() => treeItems.count()).toBeLessThan(150);

      const readSpacerHeights = async () =>
        outlinePanel.evaluate((panel) => {
          const top = panel.querySelector('.outline-spacer-top');
          const bottom = panel.querySelector('.outline-spacer-bottom');
          return {
            top: top ? top.getBoundingClientRect().height : -1,
            bottom: bottom ? bottom.getBoundingClientRect().height : -1,
          };
        });

      await expect.poll(async () => (await readSpacerHeights()).top).toBe(0);
      await expect.poll(async () => (await readSpacerHeights()).bottom).toBeGreaterThan(50000);

      const firstChildRow = tree.locator('[data-node-id="1"] > .outline-row');
      await expect(firstChildRow).toHaveAttribute('title', `${longTagName} — urn:example`);
      const firstRowHeight = await firstChildRow.evaluate(
        (el) => el.getBoundingClientRect().height,
      );
      expect(firstRowHeight).toBe(28);

      // End -> tail item focused, bottom spacer drops to 0, top spacer expands
      const rootItem = tree.locator('[data-node-id="0"]');
      await rootItem.focus();
      await expect(rootItem).toBeFocused();
      await page.keyboard.press('End');

      const lastItem = tree.locator(`[data-node-id="${totalItems}"]`);
      await expect(lastItem).toBeFocused();
      await expect(lastItem).toHaveAttribute('aria-level', '2');
      await expect(lastItem).toHaveAttribute('aria-setsize', String(totalItems));
      await expect(lastItem).toHaveAttribute('aria-posinset', String(totalItems));
      await expect.poll(() => outlinePanel.evaluate((el) => el.scrollTop)).toBeGreaterThan(30000);
      await expect.poll(async () => (await readSpacerHeights()).top).toBeGreaterThan(50000);
      await expect.poll(async () => (await readSpacerHeights()).bottom).toBe(0);
      await expect.poll(() => treeItems.count()).toBeLessThan(150);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:outline-virtualized-tail`);
      }

      // Home -> root item focused at top again
      await page.keyboard.press('Home');
      await expect(rootItem).toBeFocused();
      await expect.poll(async () => (await readSpacerHeights()).top).toBe(0);
      await expect.poll(async () => (await readSpacerHeights()).bottom).toBeGreaterThan(50000);

      // Manual scroll away from focused root keeps roving focus intact in DOM (.is-pinned-outside)
      await outlinePanel.evaluate((el) => {
        el.scrollTop = 35000;
        el.dispatchEvent(new Event('scroll'));
      });
      await expect.poll(async () => (await readSpacerHeights()).top).toBeGreaterThan(0);
      await expect.poll(async () => (await readSpacerHeights()).bottom).toBeGreaterThan(0);
      await expect(tree.locator('[data-node-id="1250"]')).toBeVisible();
      await expect(rootItem).toHaveClass(/is-pinned-outside/);
      await expect(rootItem).toBeFocused();
      await expect.poll(() => treeItems.count()).toBeLessThan(150);

      // Caret sync via editor search scrolls distant row 2400 into view without stealing editor focus
      await page.locator('#search-button').click();
      const searchInput = page.locator('#cm-host .cm-search input[name="search"]');
      await expect(searchInput).toBeVisible();
      await searchInput.fill('target-2400');
      // CodeMirror commits the typed query on keyup, so the first Enter only commits it and the
      // second Enter jumps to the (unique) match.
      await searchInput.press('Enter');
      await searchInput.press('Enter');
      await expect
        .poll(() => page.locator('#cm-host').getAttribute('data-caret-offset'))
        .not.toBe('0');
      await searchInput.press('Escape');

      const distantItem = tree.locator('[data-node-id="2400"]');
      await expect(distantItem).toHaveAttribute('aria-selected', 'true');
      await expect.poll(() => outlinePanel.evaluate((el) => el.scrollTop)).toBeGreaterThan(30000);
      await expect.poll(() => treeItems.count()).toBeLessThan(150);

      const shadowState = await readShadowEditorDomState(page);
      expect(shadowState.activeInsideContent).toBe(true);

      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:outline-virtualized-synced`);
      }

      await assertCleanPage(collectors);
    });
  });
}
