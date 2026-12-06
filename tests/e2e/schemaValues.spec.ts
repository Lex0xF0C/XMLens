import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  detectPlatformShortcuts,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:simpleType name="Level"><xs:restriction base="xs:string">
    <xs:enumeration value="low"/><xs:enumeration value="mid"/><xs:enumeration value="high"/>
  </xs:restriction></xs:simpleType>
  <xs:complexType name="Item"><xs:attribute name="level" type="Level"/></xs:complexType>
  <xs:element name="item" type="Item"/>
</xs:schema>`;
const INSTANCE = '<item xmlns="urn:t" level="low"/>';
const OTHER = '<item xmlns="urn:t" level="extreme"/>';

for (const locale of LOCALES) {
  test.describe(`XMLens schema vocabularies (${locale})`, () => {
    test('shows enumerated values against the values used in instances', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('item');

      await page.locator('#schema-ref-tab-values').click();
      const panel = page.locator('#schema-ref-panel-values');
      await expect(panel.locator('table').first()).toContainText('high');
      await panel
        .locator('#ref-val-file')
        .setInputFiles([
          buildInputFilePayload('a.xml', encodeUtf8Bytes(INSTANCE)),
          buildInputFilePayload('b.xml', encodeUtf8Bytes(OTHER)),
        ]);
      await panel.locator('#ref-val-file-run').click();
      const table = panel.locator('table').first();
      await expect(table).toContainText('extreme');
      await expect(table.locator('.ref-val-notlisted')).toHaveCount(1);
      await expectNoAxeViolations(page, `${locale}:schema-values`);

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
