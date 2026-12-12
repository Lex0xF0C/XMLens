import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

// Synthetic document model: recursive sections, text blocks, inline markup, values, a marker.
const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:element name="doc"><xs:annotation><xs:documentation xml:lang="en">The document.</xs:documentation></xs:annotation>
    <xs:complexType><xs:sequence>
      <xs:element name="meta" type="MetaType"/>
      <xs:element ref="section" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
  <xs:complexType name="MetaType"><xs:sequence>
    <xs:element name="title" type="xs:string"/>
    <xs:element name="draft" type="Empty" minOccurs="0"/>
  </xs:sequence></xs:complexType>
  <xs:complexType name="Empty"><xs:attribute name="by" type="xs:string"/></xs:complexType>
  <xs:element name="section" type="SectionType"/>
  <xs:complexType name="SectionType"><xs:sequence>
    <xs:element name="heading" type="xs:string"/>
    <xs:choice maxOccurs="unbounded"><xs:element ref="section"/><xs:element ref="p"/></xs:choice>
  </xs:sequence></xs:complexType>
  <xs:element name="p" type="Inline"/>
  <xs:complexType name="Inline" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
    <xs:element ref="b"/>
  </xs:choice></xs:complexType>
  <xs:element name="b" type="Inline"/>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema overview and layers (${locale})`, () => {
    test('opens on an overview and shows the layers of the model', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();

      const overview = page.locator('#ref-overview');
      await expect(overview).toBeVisible();
      await expect(page.locator('#schema-ref-tab-overview')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      // Root candidates, design style, recursion, and hubs.
      await expect(overview.locator('table').nth(1)).toContainText('doc');
      await expect(overview.locator('[data-style]')).toBeVisible();
      await expect(overview).toContainText(t(locale, 'ref.layer.kind.mixed'));
      await expect(overview).toContainText('SectionType');
      await expectNoAxeViolations(page, `${locale}:schema-overview`);

      // The layer map: bands, selection marks parents and children, recursive groups.
      await page.locator('#ref-ov-open-layers').click();
      const layers = page.locator('#ref-layers');
      await expect(layers).toBeVisible();
      const band = (layer: string) => layers.locator(`[data-layer="${layer}"]`);
      await expect(band('root')).toContainText('doc');
      await expect(band('hierarchy')).toContainText('section');
      await expect(band('block')).toContainText('p');
      await expect(band('inline')).toContainText('b');
      await expect(band('value')).toContainText('title');
      await expect(band('marker')).toContainText('draft');

      await layers.locator('[data-name="section"]').click();
      await expect(layers.locator('[data-name="section"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(layers.locator('[data-name="doc"]')).toHaveAttribute('data-role', 'parent');
      await expect(layers.locator('[data-name="p"]')).toHaveAttribute('data-role', 'child');
      await expect(page.locator('#ref-layers-detail')).toContainText('heading');
      await expect(layers.locator('table').last()).toContainText('section');
      await expectNoAxeViolations(page, `${locale}:schema-layers`);

      // Filtering narrows the bands; relations opens centred on the selected name.
      await page.locator('#ref-layers-filter').fill('hea');
      await expect(band('value').locator('[data-name="heading"]')).toBeVisible();
      await expect(band('value').locator('[data-name="title"]')).toHaveCount(0);
      await page
        .locator('#ref-layers-detail')
        .getByRole('button', { name: t(locale, 'ref.card.relations') })
        .click();
      await expect(page.locator('#schema-ref-tab-relations')).toHaveAttribute(
        'aria-selected',
        'true',
      );

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
