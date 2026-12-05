import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  readEditorCaretOffset,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:simpleType name="Status">
    <xs:annotation><xs:documentation>Lifecycle state of a party.</xs:documentation></xs:annotation>
    <xs:restriction base="xs:string">
      <xs:enumeration value="open"/>
      <xs:enumeration value="closed"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:complexType name="Party">
    <xs:sequence>
      <xs:element name="name" type="xs:string">
        <xs:annotation><xs:documentation>表示名 Display name</xs:documentation></xs:annotation>
      </xs:element>
    </xs:sequence>
    <xs:attribute name="status" type="Status" use="required"/>
  </xs:complexType>
  <xs:element name="order">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="buyer" type="Party"/>
        <xs:element name="seller" type="Party" minOccurs="0" maxOccurs="unbounded"/>
      </xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema explorer (${locale})`, () => {
    test('lists the structure with details, search, focus, and jump to source', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);

      const editor = page.locator('#cm-host .cm-content');
      await editor.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);

      await page.locator('#explorer-open-button').click();
      const dialog = page.locator('dialog.schema-explorer-dialog');
      await expect(dialog).toBeVisible();
      const rows = page.locator('#schema-explorer-rows tr');
      await expect(rows.first()).toContainText('order');
      await expect(page.locator('#schema-explorer-root option')).toHaveCount(1);
      // Initial expansion shows the content model, types, cardinality and constraints.
      await expect(rows.filter({ hasText: 'seller' })).toContainText('0..*');
      await expect(rows.filter({ hasText: '@status' }).first()).toContainText(
        'enumeration: open | closed',
      );
      await expect(rows.filter({ hasText: '@status' }).first()).toContainText(
        t(locale, 'explorer.required'),
      );
      await expectNoAxeViolations(page, `${locale}:schema-explorer`);

      // Selecting a row shows full details, including the type description and other uses.
      await rows.filter({ hasText: 'buyer' }).click();
      const detail = page.locator('#schema-explorer-detail-body');
      await expect(detail).toContainText('/order/buyer');
      await expect(detail).toContainText(t(locale, 'explorer.noDescription'));
      await expect(page.locator('#schema-explorer-usages')).toContainText('/order/seller');
      await rows.filter({ hasText: '@status' }).first().click();
      await expect(detail).toContainText('Lifecycle state of a party.');
      await expect(detail).toContainText('closed');

      // Keyboard: arrows move, left collapses.
      await rows.first().focus();
      await page.keyboard.press('ArrowLeft');
      await expect(rows).toHaveCount(1);
      await page.keyboard.press('ArrowRight');
      await expect(rows.nth(1)).toBeVisible();

      // Search keeps matches in context; the "no description" filter lists undocumented items.
      await page.locator('#schema-explorer-search').fill('display');
      await expect(rows.filter({ hasText: 'name' }).first()).toBeVisible();
      await expect(rows.filter({ hasText: '@status' })).toHaveCount(0);
      await page.locator('#schema-explorer-search').fill('');
      await page.locator('#schema-explorer-missing').check();
      await expect(rows.filter({ hasText: 'buyer' })).toHaveCount(1);
      await expect(rows.filter({ hasText: 'name' })).toHaveCount(0);
      await page.locator('#schema-explorer-missing').uncheck();

      // Focus narrows to one subtree and can be undone.
      await rows.filter({ hasText: 'seller' }).click();
      await page.locator('#schema-explorer-focus').click();
      await expect(rows.filter({ hasText: 'buyer' })).toHaveCount(0);
      await page.locator('#schema-explorer-unfocus').click();
      await expect(rows.filter({ hasText: 'buyer' })).toHaveCount(1);

      // Jump to the declaration in the editor.
      await rows.filter({ hasText: 'seller' }).click();
      await page.locator('#schema-explorer-goto').click();
      await expect(dialog).toBeHidden();
      const caret = await readEditorCaretOffset(page);
      expect(caret).toBe(XSD.indexOf('<xs:element name="seller"'));

      await assertCleanPage(collectors);
    });

    test('reports a non-schema document with a localized message', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      const editor = page.locator('#cm-host .cm-content');
      await editor.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root/>');
      await page.locator('#explorer-open-button').click();
      await expect(page.locator('#schema-explorer-status')).toContainText(
        t(locale, 'diagram.error.not-schema'),
      );
      await expect(page.locator('#schema-explorer-rows tr')).toHaveCount(0);
      await page.locator('#schema-explorer-close').click();
      await expect(page.locator('#explorer-open-button')).toBeFocused();
      await assertCleanPage(collectors);
    });
  });
}
