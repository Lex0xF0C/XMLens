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

const SCHEMA = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t" elementFormDefault="qualified">
  <xs:element name="root"><xs:complexType><xs:sequence>
    <xs:element name="n" type="xs:int"/>
  </xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens XSD validation (${locale})`, () => {
    test('validates the active document against selected schema files', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval; WASM worker in Firefox/WebKit is unverified (ADR-0018) and covered by this test where it runs',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.insertText('<root xmlns="urn:t"><n>abc</n></root>');
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
      );

      await page.locator('#xsd-button').click();
      const dialog = page.locator('dialog.xsd-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.locator('#xsd-file-count')).toContainText(t(locale, 'xsd.dialog.noFiles'));
      await expectNoAxeViolations(page, `${locale}:xsd-dialog-empty`);

      await page.locator('#xsd-validate').click();
      await expect(page.locator('#xsd-dialog-status')).toContainText(
        t(locale, 'xsd.dialog.noRoot'),
      );

      await page
        .locator('#xsd-files-input')
        .setInputFiles(buildInputFilePayload('main.xsd', encodeUtf8Bytes(SCHEMA)));
      await expect(page.locator('#xsd-file-list')).toContainText('main.xsd');
      await expectNoAxeViolations(page, `${locale}:xsd-dialog-files`);

      await page.locator('#xsd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('#xsd-button')).toBeFocused();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'xsd.result.invalid'));
      await expect(page.locator('.diag-list')).toContainText('abc');
      await expectNoAxeViolations(page, `${locale}:xsd-invalid-diagnostics`);

      // Editing clears the stale XSD result; a corrected document validates again.
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText('<root xmlns="urn:t"><n>42</n></root>');
      await expect(page.locator('.diag-message')).not.toContainText(
        t(locale, 'xsd.result.invalid'),
      );
      expect(await readEditorText(page)).toContain('42');

      await page.locator('#xsd-button').click();
      await expect(page.locator('#xsd-file-list')).toContainText('main.xsd');
      await page.locator('#xsd-validate').click();
      await expect(dialog).not.toBeVisible();
      await expect(page.locator('.diag-message')).toContainText(t(locale, 'xsd.result.valid'));
      await expect(page.locator('.diag-list')).toContainText(t(locale, 'diagnostics.xsd.valid'));

      await assertCleanPage(collectors);
    });
  });
}
