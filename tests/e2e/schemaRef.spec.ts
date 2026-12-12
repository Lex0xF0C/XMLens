import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  buildInputFilePayload,
  encodeUtf8Bytes,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:t" xmlns="urn:t">
  <xs:attributeGroup name="core">
    <xs:attribute name="eId" type="xs:ID"/>
    <xs:attribute name="lang" type="xs:language" default="en"/>
  </xs:attributeGroup>
  <xs:simpleType name="Status">
    <xs:annotation><xs:documentation>Lifecycle state.</xs:documentation></xs:annotation>
    <xs:restriction base="xs:string"><xs:enumeration value="open"/><xs:enumeration value="closed"/></xs:restriction>
  </xs:simpleType>
  <xs:group name="inlines">
    <xs:choice><xs:element name="b" type="xs:string"/><xs:element name="i" type="xs:string"/></xs:choice>
  </xs:group>
  <xs:complexType name="Base">
    <xs:annotation><xs:documentation>Common parts.</xs:documentation></xs:annotation>
    <xs:sequence><xs:element name="head" type="xs:string"/></xs:sequence>
    <xs:attributeGroup ref="core"/>
    <xs:attribute name="status" type="Status" use="required"/>
  </xs:complexType>
  <xs:complexType name="Derived">
    <xs:complexContent><xs:extension base="Base">
      <xs:sequence>
        <xs:group ref="inlines" minOccurs="0" maxOccurs="unbounded"/>
        <xs:element ref="note" minOccurs="0"/>
      </xs:sequence>
      <xs:attribute name="extra" type="xs:int"/>
    </xs:extension></xs:complexContent>
  </xs:complexType>
  <xs:element name="doc" type="Derived"><xs:annotation><xs:documentation>The document.</xs:documentation></xs:annotation></xs:element>
  <xs:element name="note" type="xs:string"/>
  <xs:element name="Note" type="Base"/>
</xs:schema>`;

for (const locale of LOCALES) {
  test.describe(`XMLens schema reference (${locale})`, () => {
    test('reads declarations as cards, navigates, and shows where elements can be written', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);

      await page.locator('#schema-ref-open').click();
      const dialog = page.locator('dialog.schema-ref-dialog');
      await expect(dialog).toBeVisible();
      const card = page.locator('#ref-card');
      await expect(page.locator('#ref-overview')).toBeVisible();
      await page.locator('#schema-ref-tab-card').click();
      await expect(card).toContainText('doc');
      await expect(card).toContainText('The document.');
      await expectNoAxeViolations(page, `${locale}:schema-ref-card`);

      // A derived type: inherited children and attributes, content model, and back references.
      await page.locator('#ref-card-list [data-key="complexType:Derived"]').click();
      await expect(card).toContainText('(‹inlines›*, note?)');
      await expect(card.locator('table').first()).toContainText('head');
      await expect(card).toContainText('@status');
      await expect(card).toContainText('@eId');
      await expect(card).toContainText('enumeration: open | closed');

      // Following the base-type link opens that card; Back returns.
      await card.getByRole('button', { name: 'Base', exact: true }).first().click();
      await expect(card).toContainText('Common parts.');
      await page.locator('#schema-ref-back').click();
      await expect(card).toContainText('(‹inlines›*, note?)');

      // Where can it be written: parents, children, and an example path.
      await page.locator('#schema-ref-tab-where').click();
      await page.locator('#ref-where-list [data-name="head"]').click();
      const where = page.locator('#ref-where-detail');
      await expect(where).toContainText('doc');
      await expect(where).toContainText('Note');
      await expect(where).toContainText('/doc/head');
      await expectNoAxeViolations(page, `${locale}:schema-ref-where`);

      await page.locator('#schema-ref-close').click();
      await expect(page.locator('#schema-ref-open')).toBeFocused();
      await assertCleanPage(collectors);
    });

    test('shows lineage, vocabulary, observations, samples, and keeps review notes', async ({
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

      await page.locator('#schema-ref-tab-lineage').click();
      const lineage = page.locator('#schema-ref-panel-lineage');
      await expect(lineage).toContainText('Base');
      await expect(lineage).toContainText('Derived');
      await expectNoAxeViolations(page, `${locale}:schema-ref-lineage`);

      await page.locator('#schema-ref-tab-compare').click();
      await page.locator('#ref-compare-a').selectOption('complexType:Base');
      await page.locator('#ref-compare-b').selectOption('complexType:Derived');
      const compare = page.locator('#schema-ref-panel-compare');
      await expect(compare).toContainText('extra');
      await expect(compare.locator('[data-status="onlyB"]').first()).toBeVisible();
      await expectNoAxeViolations(page, `${locale}:schema-ref-compare`);

      for (const [id, pattern] of [
        ['#schema-ref-export-md', /^schema-reference\.md$/],
        ['#schema-ref-export-html', /^schema-reference\.html$/],
      ] as const) {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
        expect(dl.suggestedFilename()).toMatch(pattern);
      }

      await page.locator('#schema-ref-tab-vocab').click();
      const vocab = page.locator('#schema-ref-panel-vocab');
      await expect(vocab.locator('table').first()).toContainText('@eId');
      // `note` and `Note` differ only by case.
      await expect(vocab).toContainText(t(locale, 'ref.obs.caseVariants'));
      await expectNoAxeViolations(page, `${locale}:schema-ref-vocab`);

      await page.locator('#schema-ref-tab-sample').click();
      const sample = page.locator('#ref-sample-output');
      await expect(sample).toContainText('<tns:doc xmlns:tns="urn:t" status="open">');
      await expect(sample).toContainText('<head>text</head>');
      await expectNoAxeViolations(page, `${locale}:schema-ref-sample`);
      const tabsBefore = await page.locator('.tab-btn').count();
      await page.locator('#ref-sample-open').click();
      await expect(page.locator('dialog.schema-ref-dialog')).toBeHidden();
      expect(await page.locator('.tab-btn').count()).toBeGreaterThan(tabsBefore);
      // Back to the schema tab, where the notes will be written.
      await page.locator('.tab-btn').first().click();

      // Review notes: add on a card, see in the ledger, export, and persist across reopen.
      await page.locator('#schema-ref-open').click();
      await page.locator('#schema-ref-tab-card').click();
      await page.locator('#ref-card-list [data-key="complexType:Base"]').click();
      const note = page.locator('#ref-card details.ref-note');
      await note.locator('summary').click();
      await note.locator('textarea').fill('Consider renaming');
      await note.getByRole('button', { name: t(locale, 'ref.note.save') }).click();
      await page.locator('#schema-ref-tab-notes').click();
      const ledger = page.locator('#schema-ref-panel-notes');
      await expect(ledger).toContainText('Consider renaming');
      await expect(ledger).toContainText(t(locale, 'ref.notes.locationBrowser'));
      await expectNoAxeViolations(page, `${locale}:schema-ref-notes`);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        ledger.getByRole('button', { name: t(locale, 'ref.notes.exportMd') }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^schema-review-.*\.md$/);

      await page.locator('#schema-ref-close').click();
      await page.locator('#schema-ref-open').click();
      await page.locator('#schema-ref-tab-notes').click();
      await expect(page.locator('#schema-ref-panel-notes')).toContainText('Consider renaming');
      await assertCleanPage(collectors);
    });

    test('saves review notes into the Project beside the schema', async ({ page, browserName }) => {
      test.skip(browserName === 'firefox', 'Firefox e2e is limited to non-axe flows (ADR-0006)');
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Demo');
      await page.locator('#explorer-create-button').click();
      await page
        .locator('#explorer-files-input')
        .setInputFiles([buildInputFilePayload('s.xsd', encodeUtf8Bytes(XSD))]);
      await expect(page.locator('.explorer-item')).toHaveCount(1);
      await page.locator('.explorer-item', { hasText: 's.xsd' }).click();
      await page.locator('#explorer-open-file-button').click();

      await page.locator('#schema-ref-open').click();
      await page.locator('#schema-ref-tab-card').click();
      await page.locator('#ref-card-list [data-key="complexType:Base"]').click();
      const note = page.locator('#ref-card details.ref-note');
      await note.locator('summary').click();
      await note.locator('textarea').fill('Project note');
      await note.getByRole('button', { name: t(locale, 'ref.note.save') }).click();
      await page.locator('#schema-ref-tab-notes').click();
      await expect(page.locator('#schema-ref-panel-notes')).toContainText(
        t(locale, 'ref.notes.locationProject', { path: 's.xsd.notes.json' }),
      );
      await page.locator('#schema-ref-close').click();
      await expect(page.locator('.explorer-item', { hasText: 's.xsd.notes.json' })).toHaveCount(1);
      await assertCleanPage(collectors);
    });

    test('compares an earlier version of the schema from the Project and from a file', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'Firefox e2e is limited to non-axe flows (ADR-0006)');
      const collectors = await attachDiagnosticsCollectors(page);
      const old = XSD.replace('<xs:element name="note" type="xs:string"/>', '').replace(
        '<xs:element ref="note" minOccurs="0"/>',
        '<xs:element name="legacy" type="xs:string"/>',
      );
      await page.goto(`./?lang=${locale}`);
      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Demo');
      await page.locator('#explorer-create-button').click();
      await page
        .locator('#explorer-files-input')
        .setInputFiles([
          buildInputFilePayload('v1.xsd', encodeUtf8Bytes(old)),
          buildInputFilePayload('v2.xsd', encodeUtf8Bytes(XSD)),
        ]);
      await expect(page.locator('.explorer-item')).toHaveCount(2);
      await page.locator('.explorer-item', { hasText: 'v2.xsd' }).click();
      await page.locator('#explorer-open-file-button').click();

      await page.locator('#schema-ref-open').click();
      await page.locator('#schema-ref-tab-versions').click();
      await page.locator('#ref-ver-project').selectOption('v1.xsd');
      await page.locator('#ref-ver-project-run').click();
      const panel = page.locator('#schema-ref-panel-versions');
      await expect(panel.locator('[data-status="added"]')).toContainText('note');
      await expect(panel.locator('[data-status="changed"]')).toContainText('legacy');
      await expectNoAxeViolations(page, `${locale}:schema-ref-versions`);

      await page
        .locator('#ref-ver-file')
        .setInputFiles(buildInputFilePayload('old.xsd', encodeUtf8Bytes(old)));
      await page.locator('#ref-ver-file-run').click();
      await expect(panel.locator('[data-status="added"]')).toContainText('note');
      await assertCleanPage(collectors);
    });

    test('reports a non-schema document with a localized message', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root/>');
      await page.locator('#schema-ref-open').click();
      await expect(page.locator('#schema-ref-status')).toContainText(
        t(locale, 'diagram.error.not-schema'),
      );
      await page.locator('#schema-ref-close').click();
      await assertCleanPage(collectors);
    });
  });
}
