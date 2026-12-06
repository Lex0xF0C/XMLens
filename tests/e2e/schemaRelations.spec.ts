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
  <xs:group name="inlines">
    <xs:choice><xs:element name="b" type="xs:string"/><xs:element ref="note"/></xs:choice>
  </xs:group>
  <xs:complexType name="Base">
    <xs:sequence><xs:element name="head" type="xs:string"/></xs:sequence>
  </xs:complexType>
  <xs:complexType name="Derived">
    <xs:complexContent><xs:extension base="Base">
      <xs:sequence><xs:group ref="inlines" minOccurs="0" maxOccurs="unbounded"/></xs:sequence>
    </xs:extension></xs:complexContent>
  </xs:complexType>
  <xs:element name="doc" type="Derived"/>
  <xs:element name="note" type="xs:string"/>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema relations (${locale})`, () => {
    test('shows the neighborhood, paths from the top, impact, and the hub map', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#ref-card')).toContainText('doc');

      await page.locator('#schema-ref-tab-relations').click();
      const panel = page.locator('#schema-ref-panel-relations');
      await panel.locator('#ref-rel-list [data-id="group:inlines"]').click();
      const svg = panel.locator('svg.rel-svg');
      // Parent on the left (the type that uses the group), children on the right.
      await expect(svg.locator('g.rel-center')).toContainText('inlines');
      await expect(svg).toContainText('Derived');
      await expect(svg).toContainText('note');
      // The same items are in the table alternative.
      await expect(panel.locator('table').first()).toContainText('Derived');
      await expectNoAxeViolations(page, `${locale}:schema-relations-around`);

      // Keyboard: Enter on a node moves the centre there.
      await svg.locator('g.rel-node', { hasText: 'Derived' }).focus();
      await page.keyboard.press('Enter');
      await expect(panel.locator('svg.rel-svg g.rel-center')).toContainText('Derived');
      await expect(panel.locator('svg.rel-svg')).toContainText('doc');
      await expect(panel.locator('svg.rel-svg')).toContainText('Base');

      // Paths from the top, through the group.
      await panel.locator('#ref-rel-graph').selectOption('name');
      await panel.locator('#ref-rel-list [data-id="note"]').click();
      await panel.locator('#ref-rel-view').selectOption('paths');
      await expect(panel.locator('.rel-paths li').first()).toContainText('doc');
      await expect(panel.locator('.rel-paths li').first()).toContainText('note');
      await expectNoAxeViolations(page, `${locale}:schema-relations-paths`);

      // Impact of a change to the base type reaches the derived type and the element using it.
      await panel.locator('#ref-rel-view').selectOption('impact');
      await panel.locator('#ref-rel-list').getByText('doc').first().waitFor();
      await panel.locator('#ref-rel-graph').selectOption('decl');
      await panel.locator('#ref-rel-list [data-id="complexType:Base"]').click();
      const impact = panel.locator('table').first();
      await expect(impact).toContainText('Derived');
      await expect(impact).toContainText('doc');
      await expectNoAxeViolations(page, `${locale}:schema-relations-impact`);

      // The hub map lists declarations by how many others depend on them, plus a matrix.
      await panel.locator('#ref-rel-view').selectOption('map');
      await expect(panel.locator('table').first()).toContainText('Base');
      await expect(panel.locator('table.rel-matrix')).toBeVisible();
      await expectNoAxeViolations(page, `${locale}:schema-relations-map`);

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
