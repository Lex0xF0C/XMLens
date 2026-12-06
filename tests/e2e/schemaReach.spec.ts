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
  <xs:element name="doc" type="BaseItem"/>
  <xs:complexType name="BaseItem"><xs:sequence><xs:element name="v" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:complexType name="ProfileItem"><xs:sequence><xs:element name="v" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:element name="removed" type="RemovedType"/>
  <xs:complexType name="RemovedType"><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence></xs:complexType>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema reachability (${locale})`, () => {
    test('lists declarations that the roots do not reach and unused types', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('doc');

      await page.locator('#schema-ref-tab-reach').click();
      const panel = page.locator('#schema-ref-panel-reach');
      await panel.locator('#ref-reach-roots').fill('doc');
      await panel.locator('#ref-reach-run').click();
      const tables = panel.locator('table');
      await expect(tables.first()).toContainText('removed');
      await expect(panel).toContainText('RemovedType');
      await expect(panel).toContainText('ProfileItem');
      await expect(panel.locator('#ref-reach-roots')).toHaveValue('doc');
      await expectNoAxeViolations(page, `${locale}:schema-reach`);

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
