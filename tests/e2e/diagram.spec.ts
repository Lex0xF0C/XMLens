import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  detectPlatformShortcuts,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  readEditorCaretOffset,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="book"><xs:complexType><xs:sequence>
    <xs:element name="title" type="xs:string"/>
    <xs:element name="note" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>
  </xs:sequence><xs:attribute name="id" type="xs:ID" use="required"/></xs:complexType></xs:element>
  <xs:element name="other" type="xs:int"/>
</xs:schema>`;

const file = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));

for (const locale of LOCALES) {
  test.describe(`XMLens diagrams (${locale})`, () => {
    test('draws the XSD structure with a text alternative and exports SVG', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);

      const editor = page.locator('#cm-host .cm-content');
      await editor.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XSD);

      await page.locator('#diagram-button').click();
      const dialog = page.locator('dialog.diagram-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.locator('#diagram-figure svg')).toBeVisible();
      await expect(page.locator('#diagram-root-select option')).toHaveCount(2);
      await expect(page.locator('#diagram-text-body')).toContainText('title : xs:string');
      await expect(page.locator('#diagram-text-body')).toContainText(
        'note : xs:string [0..unbounded]',
      );
      await expect(page.locator('#diagram-text-body')).toContainText('@id : xs:ID [required]');
      await expectNoAxeViolations(page, `${locale}:diagram-schema`);

      // Attributes can be folded into one box per element.
      await page.getByLabel(t(locale, 'diagram.collapseAttributes')).check();
      await expect(page.locator('#diagram-text-body')).toContainText('@×1 : @id!');
      await page.getByLabel(t(locale, 'diagram.collapseAttributes')).uncheck();
      await expect(page.locator('#diagram-text-body')).toContainText('@id : xs:ID [required]');

      await page.locator('#diagram-root-select').selectOption('other');
      await expect(page.locator('#diagram-text-body')).toContainText('other : xs:int');

      // The chosen root is shared with the other schema views.
      await page.locator('#diagram-close').click();
      await page.locator('#schema-ref-open').click();
      await page.locator('#schema-ref-tab-card').click();
      await expect(page.locator('#ref-card .ref-card-title')).toHaveText('other');
      await page.locator('#schema-ref-close').click();
      await page.locator('#diagram-button').click();
      await expect(page.locator('#diagram-root-select')).toHaveValue('other');

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#diagram-save-svg').click(),
      ]);
      expect(download.suggestedFilename()).toBe('diagram.svg');

      await page.locator('#diagram-close').click();
      await expect(page.locator('#diagram-button')).toBeFocused();

      // A non-schema document gets a localized message instead of a diagram.
      await editor.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<root/>');
      await page.locator('#diagram-button').click();
      await expect(page.locator('#diagram-dialog-status')).toContainText(
        t(locale, 'diagram.error.not-schema'),
      );
      await expect(page.locator('#diagram-figure svg')).toHaveCount(0);

      await assertCleanPage(collectors);
    });

    test('draws the Project dependency graph including unresolved references', async ({ page }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Graph');
      await page.locator('#explorer-create-button').click();
      const main =
        '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="part.xsd"/><xs:include schemaLocation="gone.xsd"/></xs:schema>';
      const part = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>';
      await page
        .locator('#explorer-files-input')
        .setInputFiles([file('main.xsd', main), file('part.xsd', part)]);
      await expect(page.locator('.explorer-item')).toHaveCount(2);
      await page.locator('.explorer-item', { hasText: 'main.xsd' }).click();
      await page.locator('#explorer-open-file-button').click();

      await page.locator('#diagram-button').click();
      await page.locator('#diagram-mode-select').selectOption('dependency');
      await expect(page.locator('#diagram-file-select')).toHaveValue('main.xsd');
      await expect(page.locator('#diagram-figure svg')).toBeVisible();
      const table = page.locator('#diagram-text-body table');
      await expect(table).toContainText('part.xsd');
      await expect(table).toContainText('gone.xsd');
      await expect(table).toContainText(t(locale, 'diagram.deps.unresolved'));
      await expectNoAxeViolations(page, `${locale}:diagram-dependency`);

      await assertCleanPage(collectors);
    });

    test('lists resolved and broken ID references and jumps to the source line', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);

      const editor = page.locator('#cm-host .cm-content');
      await editor.click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText('<doc>');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('<sec eId="s1"/>');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('<ref href="#s1"/><ref href="#lost"/></doc>');

      await page.locator('#diagram-button').click();
      await page.locator('#diagram-mode-select').selectOption('references');
      await expect(page.locator('#diagram-dialog-status')).toContainText('1');
      await expect(page.locator('#diagram-figure svg')).toBeVisible();
      const table = page.locator('#diagram-text-body table');
      await expect(table).toContainText('lost');
      await expect(table).toContainText(t(locale, 'diagram.refs.broken'));
      await expect(table).toContainText(t(locale, 'diagram.refs.ok'));
      await expectNoAxeViolations(page, `${locale}:diagram-references`);

      // Broken references sort first; jumping closes the dialog and moves the caret to line 3.
      await table.locator('tr').nth(1).locator('button').click();
      await expect(page.locator('dialog.diagram-dialog')).not.toBeVisible();
      await expect.poll(() => readEditorCaretOffset(page)).toBeGreaterThan(10);

      await assertCleanPage(collectors);
    });

    test('expands included schema documents, exports PNG, and checks links to other files', async ({
      page,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Multi');
      await page.locator('#explorer-create-button').click();
      const main =
        '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="types.xsd"/><xs:element name="doc" type="PartType"/></xs:schema>';
      const types =
        '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:complexType name="PartType"><xs:sequence><xs:element name="inner" type="xs:string"/></xs:sequence></xs:complexType></xs:schema>';
      const linked =
        '<doc><a href="target.xml#t1"/><a href="target.xml#nope"/><a href="missing.xml"/><a href="https://example.com/x"/></doc>';
      const target = '<doc><x id="t1"/></doc>';
      await page
        .locator('#explorer-files-input')
        .setInputFiles([
          file('main.xsd', main),
          file('types.xsd', types),
          file('linked.xml', linked),
          file('target.xml', target),
        ]);
      await expect(page.locator('.explorer-item')).toHaveCount(4);

      // Included type content appears in the diagram of the Project-bound schema.
      await page.locator('.explorer-item', { hasText: 'main.xsd' }).click();
      await page.locator('#explorer-open-file-button').click();
      await page.locator('#diagram-button').click();
      await expect(page.locator('#diagram-text-body')).toContainText('inner : xs:string');
      await expect(page.locator('#diagram-text-body')).not.toContainText('(external)');

      const [png] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#diagram-save-png').click(),
      ]);
      expect(png.suggestedFilename()).toBe('diagram.png');
      const stream = await png.createReadStream();
      let first: Uint8Array | undefined;
      for await (const chunk of stream) {
        first = chunk as Uint8Array;
        break;
      }
      expect(Array.from((first ?? new Uint8Array()).slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
      await page.locator('#diagram-close').click();

      // Cross-file link check on a Project document.
      await page.locator('.explorer-item', { hasText: 'linked.xml' }).click();
      await page.locator('#explorer-open-file-button').click();
      await page.locator('#diagram-button').click();
      await page.locator('#diagram-mode-select').selectOption('references');
      const body = page.locator('#diagram-text-body');
      await expect(body).toContainText(t(locale, 'diagram.refs.cross.missing-fragment'));
      await expect(body).toContainText(t(locale, 'diagram.refs.cross.missing-file'));
      await expect(body).toContainText(t(locale, 'diagram.refs.cross.external-url'));
      await expect(body).toContainText(t(locale, 'diagram.refs.cross.ok'));
      await expectNoAxeViolations(page, `${locale}:diagram-cross-file`);

      await assertCleanPage(collectors);
    });
  });
}
