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
  });
}
