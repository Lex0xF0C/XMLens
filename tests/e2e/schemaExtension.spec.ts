import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:element name="doc" type="DocType"/>
  <xs:complexType name="DocType"><xs:sequence>
    <xs:element name="title" type="xs:string"/>
    <xs:any namespace="##other" processContents="lax" minOccurs="0"/>
  </xs:sequence><xs:anyAttribute namespace="##other" processContents="skip"/></xs:complexType>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema extension points (${locale})`, () => {
    test('lists extension paths, the declarations they affect, and exports', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('doc');

      await page.locator('#schema-ref-tab-extension').click();
      const panel = page.locator('#schema-ref-panel-extension');
      const table = panel.locator('table').first();
      await expect(table).toContainText('##other, lax');
      await expect(table).toContainText('##other, skip');
      await table.locator('button').first().click();
      await expect(panel).toContainText('doc');
      await expectNoAxeViolations(page, `${locale}:schema-extension`);

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
