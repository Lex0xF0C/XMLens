import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  detectPlatformShortcuts,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{2}-\\d{3}"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="Size"><xs:restriction base="xs:int"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="Count"><xs:restriction base="xs:int"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType>
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element name="title" type="xs:string" minOccurs="0"/>
    <xs:element name="item" type="Size" maxOccurs="unbounded"/>
    <xs:element name="extra" type="Count" minOccurs="0"/>
  </xs:sequence><xs:attribute name="code" type="Code"/></xs:complexType></xs:element>
</xs:schema>`;

const DOC_A = '<doc xmlns="urn:t" code="AB-123"><title>a</title><item>1</item></doc>';
const DOC_B = '<doc xmlns="urn:t"><title>b</title><item>2</item><bogus/></doc>';

for (const locale of LOCALES) {
  test.describe(`XMLens schema data types and usage (${locale})`, () => {
    test('maps data types and sets document structure against the schema', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();

      // Data types: tree under built-ins, example for the pattern, identical types.
      await page.locator('#schema-ref-tab-types').click();
      const types = page.locator('#ref-types');
      await expect(types.locator('[data-group="int"]')).toContainText('Size');
      await expect(types.locator('[data-group="string"]')).toContainText('AA-000');
      await expect(types.locator('ul.ref-obs')).toContainText('Count');
      await expectNoAxeViolations(page, `${locale}:schema-types`);

      // In documents: scan two local files.
      await page.locator('#schema-ref-tab-usage').click();
      await page
        .locator('#ref-usage-file')
        .setInputFiles([
          buildInputFilePayload('a.xml', encodeUtf8Bytes(DOC_A)),
          buildInputFilePayload('b.xml', encodeUtf8Bytes(DOC_B)),
        ]);
      await page.locator('#ref-usage-file-run').click();
      const result = page.locator('#ref-usage-result');
      await expect(result.locator('tr[data-finding="notDeclared"]')).toContainText('bogus');
      await expect(result.locator('tr[data-finding="unused"]')).toContainText('extra');
      await expect(result.locator('tr[data-finding="neverMoreThanOne"]')).toContainText('item');
      await expect(result.locator('tr[data-finding="alwaysPresent"]')).toContainText('title');
      await expectNoAxeViolations(page, `${locale}:schema-usage`);

      // The layer map shows the counts.
      await page.locator('#schema-ref-tab-layers').click();
      await expect(page.locator('#ref-layers [data-name="item"]')).toContainText('·2');
      await expect(page.locator('#ref-layers [data-name="extra"]')).toHaveAttribute(
        'aria-label',
        new RegExp(t(locale, 'ref.layer.notUsed')),
      );

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
