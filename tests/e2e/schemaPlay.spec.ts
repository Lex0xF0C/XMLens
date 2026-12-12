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

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element name="head" type="xs:string"/>
    <xs:choice maxOccurs="unbounded"><xs:element ref="p"/><xs:element name="list" type="ListType"/></xs:choice>
  </xs:sequence></xs:complexType></xs:element>
  <xs:complexType name="ListType"><xs:sequence><xs:element name="item" type="xs:string" maxOccurs="unbounded"/></xs:sequence></xs:complexType>
  <xs:element name="p" type="xs:string"/>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens content model playground (${locale})`, () => {
    test('composes children from what may come next and checks sequences', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);
      await page.locator('#schema-ref-open').click();
      await page.locator('#schema-ref-tab-play').click();

      const play = page.locator('#ref-play');
      await expect(play).toContainText('(head, (p | list)+)');
      await expect(play.locator('svg.rr-svg')).toBeVisible();
      const next = page.locator('#ref-play-next');
      await expect(next.locator('button')).toHaveText(['head']);
      await expect(play).toContainText(t(locale, 'ref.play.cannotEnd'));
      await expectNoAxeViolations(page, `${locale}:schema-play`);

      await next.locator('[data-name="head"]').click();
      await expect(next.locator('button')).toHaveText(['list', 'p']);
      await next.locator('[data-name="list"]').click();
      await expect(play).toContainText(t(locale, 'ref.play.canEnd'));

      // Descend into the list and add an item; the breadcrumb leads back.
      await page.locator('#ref-play-written [data-name="list"]').click();
      await expect(play).toContainText('item+');
      await next.locator('[data-name="item"]').click();
      await page.locator('.ref-play-crumbs').getByRole('button', { name: 'doc' }).click();
      await page.locator('#ref-play-show-xml').click();
      await expect(page.locator('#ref-play-xml')).toContainText('<list>');
      await expect(page.locator('#ref-play-xml')).toContainText('<item>text</item>');

      // Sequence check explains why a name cannot come.
      await page.locator('#ref-play-seq').fill('p head');
      await page.locator('#ref-play-check').click();
      await expect(page.locator('#ref-play-result')).toContainText('head');
      await page.locator('#ref-play-seq').fill('head p p');
      await page.locator('#ref-play-check').click();
      await expect(page.locator('#ref-play-result')).toContainText(
        t(locale, 'ref.play.check.ok', { count: 3 }),
      );
      await expectNoAxeViolations(page, `${locale}:schema-play-composed`);

      // Opening from a card selects that declaration.
      await page.locator('#schema-ref-tab-card').click();
      await page.locator('#ref-card-list [data-key="complexType:ListType"]').click();
      await page
        .locator('#ref-card')
        .getByRole('button', { name: t(locale, 'ref.card.play') })
        .click();
      await expect(play).toContainText('item+');

      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
