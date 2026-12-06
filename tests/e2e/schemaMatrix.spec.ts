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

const schema = (
  use: string,
): string => `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:element name="item"><xs:complexType><xs:attribute name="level" type="xs:string" use="${use}"/></xs:complexType></xs:element>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens validation matrix (${locale})`, () => {
    test('lists instances that pass in one schema but not in another', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(schema('optional'));
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('item');

      await page.locator('#schema-ref-tab-matrix').click();
      const panel = page.locator('#schema-ref-panel-matrix');
      await panel
        .locator('#ref-mat-schema-files')
        .setInputFiles([
          buildInputFilePayload('loose.xsd', encodeUtf8Bytes(schema('optional'))),
          buildInputFilePayload('strict.xsd', encodeUtf8Bytes(schema('required'))),
        ]);
      await panel
        .locator('#ref-mat-instance-files')
        .setInputFiles([
          buildInputFilePayload('with.xml', encodeUtf8Bytes('<item xmlns="urn:t" level="a"/>')),
          buildInputFilePayload('without.xml', encodeUtf8Bytes('<item xmlns="urn:t"/>')),
        ]);
      await panel.locator('#ref-mat-run').click();
      const table = panel.locator('table').first();
      await expect(table).toContainText('without.xml', { timeout: 30_000 });
      await expect(table.locator('.ref-mat-mixed')).toHaveCount(1);
      await expect(table.locator('.ref-mat-mixed')).toContainText('without.xml');
      await expectNoAxeViolations(page, `${locale}:schema-matrix`);

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
