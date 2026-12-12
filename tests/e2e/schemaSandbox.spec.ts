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

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t" elementFormDefault="qualified">
  <xs:complexType name="Party"><xs:sequence>
    <xs:element name="name" type="xs:string"/>
  </xs:sequence></xs:complexType>
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element name="title" type="xs:string" minOccurs="0"/>
    <xs:element name="item" type="xs:string" maxOccurs="unbounded"/>
    <xs:element name="party" type="Party"/>
  </xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

const DOC = '<doc xmlns="urn:t"><item>a</item><item>b</item><party><name>x</name></party></doc>';

for (const locale of LOCALES) {
  test.describe(`XMLens schema what-if sandbox (${locale})`, () => {
    test('edits a working copy and shows the effects', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();

      // Scan one document so the sandbox can check it later.
      await page.locator('#schema-ref-tab-usage').click();
      await page
        .locator('#ref-usage-file')
        .setInputFiles([buildInputFilePayload('a.xml', encodeUtf8Bytes(DOC))]);
      await page.locator('#ref-usage-file-run').click();
      await expect(page.locator('#ref-usage-result')).toContainText('item');

      await page.locator('#schema-ref-tab-sandbox').click();
      const box = page.locator('#ref-sandbox');
      const status = page.locator('#ref-sb-status');
      const effects = page.locator('#ref-sb-effects');
      await expect(effects).toContainText(t(locale, 'ref.sb.unchanged'));

      // Rename the complex type: the element that uses it changes too.
      await box
        .locator('#ref-sb-pick')
        .selectOption({ label: `Party (${t(locale, 'ref.kind.complexType')})` });
      await box.locator('#ref-sb-rename').fill('Agent');
      await box.locator('#ref-sb-rename-run').click();
      await expect(effects.locator('tr[data-status="added"]')).toContainText('Agent');
      await expect(effects.locator('tr[data-status="removed"]')).toContainText('Party');
      await expect(box.locator('#ref-sb-rename')).toHaveValue('Agent');
      await expectNoAxeViolations(page, `${locale}:schema-sandbox`);

      // Limit item to at most one occurrence: the scanned document breaks.
      await box
        .locator('#ref-sb-pick')
        .selectOption({ label: `doc (${t(locale, 'ref.kind.element')})` });
      await box.getByRole('textbox', { name: t(locale, 'ref.sb.max', { name: 'item' }) }).fill('1');
      await box
        .getByRole('button', { name: t(locale, 'ref.sb.applyOccursFor', { name: 'item' }) })
        .click();
      await expect(status).toContainText('item');
      await expect(effects.locator('tr[data-status="changed"]')).toContainText('doc');
      await page.locator('#ref-sb-docs').click();
      await expect(page.locator('#ref-sb-checks')).toContainText(
        t(locale, 'ref.sb.check.docs', { total: 1, broken: 1, fixed: 0 }),
      );

      // Undo, then back to the original.
      await page.locator('#ref-sb-undo').click();
      await expect(status).toHaveText(t(locale, 'ref.sb.undone'));
      await box.getByRole('button', { name: t(locale, 'ref.sb.reset') }).click();
      await expect(effects).toContainText(t(locale, 'ref.sb.unchanged'));

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
