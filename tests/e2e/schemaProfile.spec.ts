import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  buildInputFilePayload,
  encodeUtf8Bytes,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const wrap = (body: string): string =>
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">${body}</xs:schema>`;
const BASE = wrap(`<xs:element name="doc" type="Doc"/>
  <xs:complexType name="Doc"><xs:sequence><xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string" minOccurs="0"/></xs:sequence></xs:complexType>`);
const PROFILE = wrap(`<xs:element name="doc" type="Doc"/>
  <xs:complexType name="Doc"><xs:sequence><xs:element name="a" type="xs:string"/><xs:element name="extra" type="xs:string"/></xs:sequence></xs:complexType>`);

for (const locale of LOCALES) {
  test.describe(`XMLens schema conformance table (${locale})`, () => {
    test('flags what a profile allows beyond the reference', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(BASE);
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('doc');

      await page.locator('#schema-ref-tab-profile').click();
      const panel = page.locator('#schema-ref-panel-profile');
      await panel
        .locator('#ref-prof-file')
        .setInputFiles(buildInputFilePayload('profile.xsd', encodeUtf8Bytes(PROFILE)));
      await panel.locator('#ref-prof-file-run').click();
      const table = panel.locator('table').first();
      await expect(table).toContainText('Doc');
      await expect(table).toContainText('extra');
      await expect(table.locator('.ref-prof-beyond')).toHaveCount(1);
      await expectNoAxeViolations(page, `${locale}:schema-profile`);

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
