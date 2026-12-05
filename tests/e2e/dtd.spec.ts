import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  detectPlatformShortcuts,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  readEditorCaretOffset,
  readEditorText,
  readShadowEditorDomState,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const BOOK_DTD = `<!ELEMENT root (item+)>
<!ELEMENT item (#PCDATA)>`;

const file = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));

for (const locale of LOCALES) {
  test.describe(`XMLens DTD validation (${locale})`, () => {
    test('validates the active document against a selected DTD file, jumps on diagnostic click, and handles malformed XML', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval; DTD WASM worker in Firefox is unverified (see xsd.spec.ts)',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);

      // Two-line document so line 2 has a strictly positive UTF-16 offset for caret-jump checks.
      const editorContent = page.locator('#cm-host .cm-content');
      await editorContent.click();
      await page.keyboard.insertText('<root>');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('<unknown/></root>');
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      // (d) Opening the dialog without a file selected and clicking Validate shows a localized prompt.
      await page.locator('#dtd-button').click();
      const dialog = page.locator('dialog.dtd-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.locator('#dtd-file-summary')).toContainText(t(locale, 'dtd.dialog.noFile'));
      await expect(page.locator('#dtd-dialog-limit')).toContainText(
        t(locale, 'dtd.dialog.limitNote'),
      );
      await expectNoAxeViolations(page, `${locale}:dtd-dialog-empty`);

      await page.locator('#dtd-validate').click();
      await expect(page.locator('#dtd-dialog-status')).toContainText(t(locale, 'dtd.dialog.noDtd'));

      // Select a local .dtd file and validate the non-conforming document.
      await page.locator('#dtd-file-input').setInputFiles(file('book.dtd', BOOK_DTD));
      await expect(page.locator('#dtd-file-summary')).toContainText(
        t(locale, 'dtd.dialog.selectedFile', { name: 'book.dtd' }),
      );
      await expectNoAxeViolations(page, `${locale}:dtd-dialog-file`);

      // (b) Invalid document -> invalid summary + diagnostics + click diagnostic moves caret to line 2.
      await page.locator('#dtd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('#dtd-button')).toBeFocused();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'dtd.result.invalid'));
      // The first diagnostic targets <root> on line 1 (offset 0); the undeclared element is reported on line 2.
      const firstDiagBtn = page
        .locator('.diag-list .diag-item-btn')
        .filter({ hasText: 'No declaration for element unknown' });
      await expect(firstDiagBtn).toBeVisible();
      await expect(page.locator('.diag-list')).toContainText('unknown');
      await expectNoAxeViolations(page, `${locale}:dtd-invalid-diagnostics`);

      await editorContent.click();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('ArrowLeft');
      }
      await expect.poll(() => readEditorCaretOffset(page)).toBe(0);

      await firstDiagBtn.click();
      await expect.poll(() => readEditorCaretOffset(page)).toBeGreaterThan(0);
      const shadowAfterJump = await readShadowEditorDomState(page);
      expect(shadowAfterJump.activeInsideContent).toBe(true);

      // (a) Edit clears stale DTD result; corrected document validates cleanly with the same DTD.
      await editorContent.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root><item>ok</item></root>');
      await expect(page.locator('.diag-message')).not.toContainText(
        t(locale, 'dtd.result.invalid'),
      );
      expect(await readEditorText(page)).toContain('<item>ok</item>');

      await page.locator('#dtd-button').click();
      await expect(page.locator('#dtd-file-summary')).toContainText('book.dtd');
      await page.locator('#dtd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'dtd.result.valid'));
      await expect(page.locator('.diag-list')).toContainText(t(locale, 'diagnostics.dtd.valid'));
      await expectNoAxeViolations(page, `${locale}:dtd-valid-diagnostics`);

      // (c) Malformed XML -> instance-error result when validated against the DTD.
      await editorContent.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root><item></root>');
      await expect(page.locator('.diag-message')).not.toContainText(t(locale, 'dtd.result.valid'));

      await page.locator('#dtd-button').click();
      await page.locator('#dtd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(
        t(locale, 'dtd.result.instanceError'),
      );
      await expectNoAxeViolations(page, `${locale}:dtd-instance-error`);

      await assertCleanPage(collectors);
    });

    test('validates the active document against a DTD file in the active Project', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval; DTD WASM worker in Firefox is unverified (see xsd.spec.ts)',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);

      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('DtdDemo');
      await page.locator('#explorer-create-button').click();
      await page
        .locator('#explorer-files-input')
        .setInputFiles([file('doc.xml', '<root><unknown/></root>'), file('schema.dtd', BOOK_DTD)]);
      await expect(page.locator('.explorer-item')).toHaveCount(2);
      await page.locator('.explorer-item', { hasText: 'doc.xml' }).click();
      await page.locator('#explorer-open-file-button').click();
      await expect(page.locator('[data-tab-id][aria-selected="true"]')).toContainText('doc.xml');

      // (e) Choose Project source and pick schema.dtd -> invalid, then edit to valid and re-check.
      await page.locator('#dtd-button').click();
      const dialog = page.locator('dialog.dtd-dialog');
      await expect(page.locator('#dtd-source-select')).toBeVisible();
      await page.locator('#dtd-source-select').selectOption('project');
      await expect(page.locator('#dtd-project-info')).toContainText('DtdDemo');
      await expect(page.locator('#dtd-project-select')).toHaveValue('schema.dtd');
      await expectNoAxeViolations(page, `${locale}:dtd-project-section`);

      await page.locator('#dtd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'dtd.result.invalid'));

      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root><item>ok</item></root>');
      await expect(page.locator('.diag-message')).not.toContainText(
        t(locale, 'dtd.result.invalid'),
      );

      await page.locator('#dtd-button').click();
      await expect(page.locator('#dtd-source-select')).toHaveValue('project');
      await page.locator('#dtd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'dtd.result.valid'));

      await assertCleanPage(collectors);
    });
  });
}
