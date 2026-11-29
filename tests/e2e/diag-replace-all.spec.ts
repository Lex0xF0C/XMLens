import { expect, test, type Page, type TestInfo } from '@playwright/test';
import {
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  readEditorDebugSnapshot,
  t,
  type DiagnosticsCollectors,
} from './helpers';

async function settleEditor(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 60));
      }),
  );
}

async function emitDiagnosticSnapshot(
  page: Page,
  collectors: DiagnosticsCollectors,
  testInfo: TestInfo,
  scenarioId: string,
  extra?: Readonly<Record<string, unknown>>,
): Promise<void> {
  await settleEditor(page);
  const [snapshot, cspViolations, styleMutations, inputEvents] = await Promise.all([
    readEditorDebugSnapshot(page),
    collectors.readCspViolations(),
    collectors.readStyleMutations(),
    collectors.readInputEvents(),
  ]);

  const payload = {
    scenario: scenarioId,
    browser: testInfo.project.name,
    lines: snapshot.lines,
    docLength: snapshot.docLength,
    caretOffset: snapshot.caretOffset,
    cspViolations,
    styleMutations,
    inputEvents,
    ...(extra ?? {}),
  };

  const json = JSON.stringify(payload);
  console.log(`[diag-replace-all:${testInfo.project.name}:${scenarioId}] ${json}`);
  await testInfo.attach(`diag-${scenarioId}.json`, {
    body: JSON.stringify(payload, null, 2),
    contentType: 'application/json',
  });
}

test.describe('Diagnostic: replace-all and Ctrl+A style/newline tracing (en)', () => {
  test('S1: load sample -> Mod+A -> type "x"', async ({ page }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.type('x');

    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S1');
  });

  test('S2: load sample -> Mod+A -> Backspace -> type "x"', async ({ page }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.press('Backspace');
    await page.keyboard.type('x');

    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S2');
  });

  test('S3: load sample -> Mod+A -> type "<root><a><b/></a></root>" and check length 24', async ({
    page,
  }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);
    const targetXml = '<root><a><b/></a></root>';

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.type(targetXml);
    await settleEditor(page);

    const preCheck = await readEditorDebugSnapshot(page);
    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S3', {
      expectedLength: targetXml.length,
      docLengthMatchesExpected: preCheck.docLength === targetXml.length,
    });
  });

  test('S4: single-line "<a/>" -> Mod+A -> type "x"', async ({ page }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    const editorContent = page.locator('#cm-host .cm-content');
    await editorContent.click();
    await page.keyboard.type('<a/>');
    await settleEditor(page);

    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.type('x');

    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S4');
  });

  test('S5 (control): empty document click -> type "<root><a><b/></a></root>" without Mod+A', async ({
    page,
  }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.type('<root><a><b/></a></root>');

    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S5');
  });

  test('S6: load sample -> Mod+A -> Enter -> type "x"', async ({ page }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('x');

    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S6');
  });

  test('S7: load sample -> Mod+A -> insertText "あ"', async ({ page }, testInfo) => {
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto('./?lang=en');
    const shortcuts = await detectPlatformShortcuts(page);

    await page.getByRole('button', { name: t('en', 'toolbar.loadSample') }).click();
    await expect(page.locator('footer.status-bar')).toContainText(t('en', 'statusBar.wellFormed'));

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.press(`${shortcuts.mod}+a`);
    await page.keyboard.insertText('あ');

    await emitDiagnosticSnapshot(page, collectors, testInfo, 'S7');
  });
});
