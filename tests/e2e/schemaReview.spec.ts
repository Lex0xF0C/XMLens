import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

// Synthetic sample written for this test; it only imitates the kinds of slips the checks look for.
const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:demo:ns/3.0" xmlns="urn:demo:ns/3.0">
  <xs:simpleType name="targetRef"><xs:restriction base="xs:anyURI"/></xs:simpleType>
  <xs:element name="hcontainer" type="xs:string"><xs:annotation><xs:documentation>The element hcontainr wraps content.</xs:documentation></xs:annotation></xs:element>
  <xs:element name="alpha" type="xs:string"><xs:annotation><xs:documentation>The element beta is first.</xs:documentation></xs:annotation></xs:element>
  <xs:element name="beta" type="xs:string"><xs:annotation><xs:documentation>The element alpha is second.</xs:documentation></xs:annotation></xs:element>
  <xs:complexType name="holder">
    <xs:choice maxOccurs="unbounded"><xs:element name="one" type="xs:string"/><xs:element name="many" type="xs:string" maxOccurs="unbounded"/></xs:choice>
    <xs:attribute name="href" type="targetRef"/>
    <xs:attribute name="version" type="xs:string" fixed="2.0"/>
  </xs:complexType>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema review checks (${locale})`, () => {
    test('lists description mismatches and weak points and jumps to the source line', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('hcontainer');

      await page.locator('#schema-ref-tab-vocab').click();
      const panel = page.locator('#schema-ref-panel-vocab');
      const desc = panel.locator('table').filter({ hasText: 'hcontainr' });
      await expect(desc).toContainText('hcontainer');
      await expect(desc).toContainText('alpha');
      await expect(desc).toContainText('beta');
      await expect(panel.locator('code', { hasText: 'targetRef' })).toHaveCount(0);
      await expect(panel).toContainText('targetRef');
      await expect(panel).toContainText('holder');
      await expect(panel).toContainText('fixed="2.0"');
      await expectNoAxeViolations(page, `${locale}:schema-review`);

      // Turn one check off: its table disappears.
      const unbounded = panel.locator('.ref-review-toggles label').nth(3).locator('input');
      await unbounded.uncheck();
      await expect(panel.locator('.ref-review-results')).not.toContainText(
        'maxOccurs="1" (default)',
      );

      // The line link closes the dialog and selects the line in the editor.
      await desc
        .locator('button.ref-link')
        .filter({ hasText: /3|3 行目/ })
        .first()
        .click();
      await expect(page.locator('dialog.schema-ref-dialog')).not.toBeVisible();
      await assertCleanPage(collectors);
    });
  });
}
