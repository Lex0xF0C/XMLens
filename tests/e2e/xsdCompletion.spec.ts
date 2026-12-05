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
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="library"><xs:complexType><xs:sequence>
    <xs:element name="shelfmark" type="xs:string"/>
    <xs:element name="volume" type="xs:string"/>
  </xs:sequence><xs:attribute name="status"><xs:simpleType><xs:restriction base="xs:string">
    <xs:enumeration value="draft"/><xs:enumeration value="final"/></xs:restriction></xs:simpleType></xs:attribute>
  </xs:complexType></xs:element>
</xs:schema>`;

for (const locale of LOCALES) {
  test(`schema-driven suggestions in the editor (${locale})`, async ({ page, browserName }) => {
    test.skip(
      browserName === 'firefox',
      'Firefox e2e is limited to non-axe flows by maintainer approval (axe crashes the page, ADR-0006); this test runs axe',
    );
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto(`./?lang=${locale}`);

    await page.locator('#xsd-button').click();
    await page
      .locator('#xsd-files-input')
      .setInputFiles(buildInputFilePayload('lib.xsd', encodeUtf8Bytes(SCHEMA)));
    await expect(page.locator('#xsd-file-list')).toContainText('lib.xsd');
    await page.locator('#xsd-complete-use').click();
    await expect(page.locator('#xsd-dialog-status')).toContainText(
      t(locale, 'xsd.complete.enabled', { count: 3 }),
    );
    await expectNoAxeViolations(page, `${locale}:xsd-dialog-completion`);
    await page.locator('#xsd-close').click();

    await page.locator('#cm-host .cm-content').click();
    await page.keyboard.type('<lib');
    const option = page.locator('.cm-tooltip-autocomplete [role="option"]', { hasText: 'library' });
    await expect(option).toBeVisible();
    await page.waitForTimeout(200); // completion ignores accept keys during its short interaction delay
    await page.keyboard.press('Enter');
    expect(await readEditorText(page)).toBe('<library');

    await page.keyboard.type(' sta');
    await expect(
      page.locator('.cm-tooltip-autocomplete [role="option"]', { hasText: 'status' }),
    ).toBeVisible();
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await page.keyboard.type('="');
    await expect(
      page.locator('.cm-tooltip-autocomplete [role="option"]', { hasText: 'final' }),
    ).toBeVisible();
    await expectNoAxeViolations(page, `${locale}:xsd-completion-popup`);
    await page.keyboard.press('Escape');

    expect(await readEditorText(page)).toContain('<library status="');
    await assertCleanPage(collectors);
  });
}
