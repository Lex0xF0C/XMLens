import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  detectPlatformShortcuts,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  readEditorCaretOffset,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const SCHEMA = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:phase id="structure"><sch:active pattern="items"/></sch:phase>
  <sch:phase id="count"><sch:active pattern="total"/></sch:phase>
  <sch:pattern id="items">
    <sch:rule context="item">
      <sch:assert test="@id">An item needs an id.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="total">
    <sch:rule context="root">
      <sch:assert test="count(item) &gt; 1">Two items are required.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

const file = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));

for (const locale of LOCALES) {
  test.describe(`XMLens Schematron validation (${locale})`, () => {
    test('validates with a selected schema, phase choice, diagnostic jump, and clears on edit', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);

      const editorContent = page.locator('#cm-host .cm-content');
      await editorContent.click();
      await page.keyboard.insertText('<root>');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('<item/></root>');
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      await page.locator('#schematron-button').click();
      const dialog = page.locator('dialog.schematron-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.locator('#schematron-file-summary')).toContainText(
        t(locale, 'schematron.dialog.noFile'),
      );
      await expectNoAxeViolations(page, `${locale}:schematron-dialog-empty`);

      await page.locator('#schematron-validate').click();
      await expect(page.locator('#schematron-dialog-status')).toContainText(
        t(locale, 'schematron.dialog.noSchema'),
      );

      await page.locator('#schematron-file-input').setInputFiles(file('rules.sch', SCHEMA));
      await expect(page.locator('#schematron-file-summary')).toContainText(
        t(locale, 'schematron.dialog.selectedFile', { name: 'rules.sch' }),
      );
      await expect(page.locator('#schematron-phase-select option')).toHaveCount(4);
      await expectNoAxeViolations(page, `${locale}:schematron-dialog-file`);

      await page.locator('#schematron-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('#schematron-button')).toBeFocused();
      await expect(page.locator('.diag-message')).toContainText(
        t(locale, 'schematron.result.invalid'),
      );
      const itemDiag = page
        .locator('.diag-list .diag-item-btn')
        .filter({ hasText: 'An item needs an id.' });
      await expect(itemDiag).toBeVisible();
      await expectNoAxeViolations(page, `${locale}:schematron-invalid-diagnostics`);

      // The last run can be exported as SVRL.
      await page.locator('#schematron-button').click();
      await expect(page.locator('#schematron-export-svrl')).toBeEnabled();
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#schematron-export-svrl').click(),
      ]);
      expect(download.suggestedFilename()).toBe('validation-report.svrl');
      const stream = await download.createReadStream();
      const decoder = new TextDecoder('utf-8');
      let svrlText = '';
      for await (const chunk of stream) {
        svrlText += decoder.decode(chunk as Uint8Array, { stream: true });
      }
      expect(svrlText).toContain('<svrl:failed-assert');
      expect(svrlText).toContain('An item needs an id.');
      await page.locator('#schematron-close').click();

      await editorContent.click();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('ArrowLeft');
      }
      await expect.poll(() => readEditorCaretOffset(page)).toBe(0);
      await itemDiag.click();
      await expect.poll(() => readEditorCaretOffset(page)).toBeGreaterThan(0);

      // Editing clears the stale result; the "structure" phase alone accepts a fixed item.
      await editorContent.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root><item id="a"/></root>');
      await expect(page.locator('.diag-message')).not.toContainText(
        t(locale, 'schematron.result.invalid'),
      );

      await page.locator('#schematron-button').click();
      await page.locator('#schematron-phase-select').selectOption('structure');
      await page.locator('#schematron-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(
        t(locale, 'schematron.result.valid'),
      );
      await expect(page.locator('.diag-list')).toContainText(
        t(locale, 'diagnostics.schematron.valid'),
      );

      // The "count" phase requires two items, so the same document becomes invalid.
      await page.locator('#schematron-button').click();
      await page.locator('#schematron-phase-select').selectOption('count');
      await page.locator('#schematron-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(
        t(locale, 'schematron.result.invalid'),
      );
      await expect(page.locator('.diag-list')).toContainText('Two items are required.');

      await assertCleanPage(collectors);
    });

    test('validates with a Schematron file in the active Project', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('SchDemo');
      await page.locator('#explorer-create-button').click();
      await page
        .locator('#explorer-files-input')
        .setInputFiles([file('doc.xml', '<root><item/></root>'), file('rules.sch', SCHEMA)]);
      await expect(page.locator('.explorer-item')).toHaveCount(2);
      await page.locator('.explorer-item', { hasText: 'doc.xml' }).click();
      await page.locator('#explorer-open-file-button').click();
      await expect(page.locator('[data-tab-id][aria-selected="true"]')).toContainText('doc.xml');

      await page.locator('#schematron-button').click();
      await page.locator('#schematron-source-select').selectOption('project');
      await expect(page.locator('#schematron-project-info')).toContainText('SchDemo');
      await expect(page.locator('#schematron-project-select')).toHaveValue('rules.sch');
      await expect(page.locator('#schematron-phase-select option')).toHaveCount(4);
      await expectNoAxeViolations(page, `${locale}:schematron-project-section`);

      await page.locator('#schematron-validate').click();
      await expect(page.locator('dialog.schematron-dialog')).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(
        t(locale, 'schematron.result.invalid'),
      );

      // Save the current document, schema, and phase as a scenario, then run it from a clean state.
      await page.locator('#schematron-button').click();
      await page.locator('#schematron-source-select').selectOption('project');
      await page.locator('#schematron-phase-select').selectOption('structure');
      await page.locator('#schematron-scenario-name').fill('Items need ids');
      await page.locator('#schematron-scenario-save').click();
      await expect(page.locator('#schematron-dialog-status')).toContainText(
        t(locale, 'schematron.scenario.saved', { name: 'Items need ids' }),
      );
      await expect(page.locator('#schematron-scenario-select option')).toHaveCount(1);
      await expectNoAxeViolations(page, `${locale}:schematron-scenarios`);
      await page.locator('#schematron-scenario-run').click();
      await expect(page.locator('dialog.schematron-dialog')).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(
        t(locale, 'schematron.result.invalid'),
      );

      // Schematron scenarios must not appear in the XSD dialog's scenario list.
      await page.locator('#xsd-button').click();
      await page.locator('#xsd-source-select').selectOption('project');
      await expect(page.locator('#xsd-scenario-select option')).toHaveText(
        t(locale, 'xsd.scenario.none'),
      );

      await assertCleanPage(collectors);
    });

    test('expands sch:include from the Project when validating', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('SchInc');
      await page.locator('#explorer-create-button').click();
      const main =
        '<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron"><sch:include href="item.sch"/></sch:schema>';
      const part =
        '<sch:pattern xmlns:sch="http://purl.oclc.org/dsdl/schematron"><sch:rule context="item"><sch:assert test="@id">Included rule: id required.</sch:assert></sch:rule></sch:pattern>';
      await page
        .locator('#explorer-files-input')
        .setInputFiles([
          file('doc.xml', '<root><item/></root>'),
          file('main.sch', main),
          file('item.sch', part),
        ]);
      await expect(page.locator('.explorer-item')).toHaveCount(3);
      await page.locator('.explorer-item', { hasText: 'doc.xml' }).click();
      await page.locator('#explorer-open-file-button').click();

      await page.locator('#schematron-button').click();
      await page.locator('#schematron-source-select').selectOption('project');
      await page.locator('#schematron-project-select').selectOption('main.sch');
      await page.locator('#schematron-validate').click();
      await expect(page.locator('dialog.schematron-dialog')).not.toBeVisible();
      await expect(page.locator('.diag-list')).toContainText('Included rule: id required.');

      await assertCleanPage(collectors);
    });
  });
}
