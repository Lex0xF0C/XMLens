import { expect, test, type Page } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  readEditorDebugSnapshot,
  t,
} from './helpers';

async function settleEditor(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 60));
      }),
  );
}

async function expectEditorDocument(page: Page, expectedText: string): Promise<void> {
  await settleEditor(page);
  const expectedLines = expectedText.split('\n');
  const snapshot = await readEditorDebugSnapshot(page);
  expect(snapshot.lines).toEqual(expectedLines);
  expect(snapshot.docLength).toBe(expectedText.length);
}

test.describe('Regression: full-selection replacement without CSP violations or trailing newline (en)', () => {
  test('S1: load sample -> Mod+A -> type "x"', async ({ page }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.type('x');

    await expectEditorDocument(page, 'x');
    await assertCleanPage(collectors);
  });

  test('S2: load sample -> Mod+A -> Backspace -> type "x"', async ({ page }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.press('Backspace');
    await page.keyboard.type('x');

    await expectEditorDocument(page, 'x');
    await assertCleanPage(collectors);
  });

  test('S3: load sample -> Mod+A -> type "<root><a><b/></a></root>" matches exact length', async ({
    page,
  }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);
    const targetXml = '<root><a><b/></a></root>';

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.type(targetXml);

    await expectEditorDocument(page, targetXml);
    await assertCleanPage(collectors);
  });

  test('S4: single-line "<a/>" -> Mod+A -> type "x"', async ({ page }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    const editorContent = page.locator('#cm-host .cm-content');
    await editorContent.click();
    await page.keyboard.type('<a/>');
    await settleEditor(page);

    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.type('x');

    await expectEditorDocument(page, 'x');
    await assertCleanPage(collectors);
  });

  test('S5 (control): empty document click -> type "<root><a><b/></a></root>" without Mod+A', async ({
    page,
  }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const targetXml = '<root><a><b/></a></root>';

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.type(targetXml);

    await expectEditorDocument(page, targetXml);
    await assertCleanPage(collectors);
  });

  test('S6: load sample -> Mod+A -> Enter -> type "x"', async ({ page }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('x');

    await expectEditorDocument(page, '\nx');
    await assertCleanPage(collectors);
  });

  test('S7: load sample -> Mod+A -> insertText "あ"', async ({ page }) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.insertText('あ');

    await expectEditorDocument(page, 'あ');
    await assertCleanPage(collectors);
  });
});
