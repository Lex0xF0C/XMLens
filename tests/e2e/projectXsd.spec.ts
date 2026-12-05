import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  readEditorText,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const file = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));

const SCHEMA = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t" elementFormDefault="qualified">
  <xs:element name="root"><xs:complexType><xs:sequence>
    <xs:element name="n" type="xs:int"/>
  </xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

const doc = (n: string) =>
  `<root xmlns="urn:t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="urn:t s.xsd"><n>${n}</n></root>`;

for (const locale of LOCALES) {
  test.describe(`XMLens Project XSD, save-back and scenarios (${locale})`, () => {
    test('validates with detected schema, saves back, and runs a saved scenario', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval; the XSD WASM worker is unverified there (ADR-0018)',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      // Project with a schema and a document that points at it.
      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Demo');
      await page.locator('#explorer-create-button').click();
      await page
        .locator('#explorer-files-input')
        .setInputFiles([file('a.xml', doc('abc')), file('s.xsd', SCHEMA)]);
      await expect(page.locator('.explorer-item')).toHaveCount(2);
      await page.locator('.explorer-item', { hasText: 'a.xml' }).click();
      await page.locator('#explorer-open-file-button').click();
      await expect(page.locator('[data-tab-id][aria-selected="true"]')).toContainText('a.xml');

      // A: validate against the Project, schema detected from xsi:schemaLocation.
      await page.locator('#xsd-button').click();
      const dialog = page.locator('dialog.xsd-dialog');
      await expect(page.locator('#xsd-source-select')).toBeVisible();
      await page.locator('#xsd-source-select').selectOption('project');
      await expect(page.locator('#xsd-project-info')).toContainText('Demo');
      await expectNoAxeViolations(page, `${locale}:xsd-project-section`);
      await page.locator('#xsd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'xsd.result.invalid'));
      await expect(page.locator('.diag-list')).toContainText('abc');

      // B: fix the document and save it back into the Project (same path, version checked).
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText(doc('42'));
      await page.locator('#save-button').click();
      const saveDialog = page.locator('dialog.save-dialog');
      await expect(saveDialog).toBeVisible();
      await expect(page.locator('#save-destination-select')).toHaveValue('project');
      await expect(page.locator('#save-filename-input')).toHaveValue('a.xml');
      await expectNoAxeViolations(page, `${locale}:save-project`);
      await saveDialog.locator('button[type="submit"]').click();
      await expect(saveDialog).not.toBeVisible();

      // The stored copy changed: reopen after a reload (a fresh tab reads from IndexedDB).
      await page.reload();
      await page.locator('.explorer-item', { hasText: 'a.xml' }).click();
      await page.locator('#explorer-open-file-button').click();
      await expect.poll(() => readEditorText(page)).toContain('<n>42</n>');

      // C: save a scenario for the open document and run it.
      await page.locator('#xsd-button').click();
      await page.locator('#xsd-source-select').selectOption('project');
      await page.locator('#xsd-project-root-select').selectOption('s.xsd');
      await page.locator('#xsd-scenario-name').fill('Check A');
      await page.locator('#xsd-scenario-save').click();
      await expect(page.locator('#xsd-dialog-status')).toContainText(
        t(locale, 'xsd.scenario.saved', { name: 'Check A' }),
      );
      await expect(page.locator('#xsd-scenario-select option')).toHaveCount(1);
      await page.locator('#xsd-scenario-run').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'xsd.result.valid'));

      await assertCleanPage(collectors);
    });
  });
}
