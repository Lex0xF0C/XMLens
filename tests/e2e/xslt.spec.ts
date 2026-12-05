import { expect, test, type Page } from '@playwright/test';
import {
  attachDiagnosticsCollectors,
  assertCleanPage,
  buildInputFilePayload,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  readEditorText,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const MAIN_XSL = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:include href="inc.xsl"/>
  <xsl:output method="xml" indent="no" omit-xml-declaration="yes"/>
  <xsl:param name="title"/>
  <xsl:template match="/root">
    <out title="{$title}">
      <xsl:for-each select="item">
        <xsl:call-template name="wrap"><xsl:with-param name="v" select="."/></xsl:call-template>
      </xsl:for-each>
      <xsl:copy-of select="document('data.xml')/d"/>
    </out>
  </xsl:template>
</xsl:stylesheet>`;
const INC_XSL = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template name="wrap"><xsl:param name="v"/><i><xsl:value-of select="$v"/></i></xsl:template>
</xsl:stylesheet>`;
const DATA_XML = '<d>data</d>';
const BROKEN_XSL = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/"><xsl:value-of select="nofn(1)"/></xsl:template>
</xsl:stylesheet>`;

const file = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));
const hasJspi = (page: Page): Promise<boolean> =>
  page.evaluate(
    () => typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function',
  );

for (const locale of LOCALES) {
  test.describe(`XMLens XSLT transformation (${locale})`, () => {
    test('shows the unsupported notice where JSPI is missing, otherwise transforms into a new tab', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval (see xsd.spec.ts)',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);
      const supported = await hasJspi(page);

      const editorContent = page.locator('#cm-host .cm-content');
      await editorContent.click();
      await page.keyboard.insertText('<root><item>a</item><item>b</item></root>');

      await page.locator('#xslt-button').click();
      const dialog = page.locator('dialog#xslt-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.locator('#xslt-dialog-limit')).toContainText(
        t(locale, 'xslt.dialog.limitNote'),
      );
      await expectNoAxeViolations(page, `${locale}:xslt-dialog-empty`);

      if (!supported) {
        await expect(page.locator('#xslt-dialog-unsupported')).toBeVisible();
        await expect(page.locator('#xslt-run')).toBeDisabled();
        await page.locator('#xslt-close').click();
        await expect(dialog).not.toBeVisible();
        await expect(page.locator('#xslt-button')).toBeFocused();
        await assertCleanPage(collectors);
        return;
      }
      await expect(page.locator('#xslt-dialog-unsupported')).toBeHidden();

      // No stylesheet selected yet.
      await page.locator('#xslt-run').click();
      await expect(page.locator('#xslt-dialog-status')).toContainText(
        t(locale, 'xslt.dialog.noRoot'),
      );

      // A broken stylesheet keeps the dialog open and lists localized diagnostics.
      await page.locator('#xslt-files-input').setInputFiles(file('broken.xsl', BROKEN_XSL));
      await page.locator('#xslt-run').click();
      await expect(page.locator('#xslt-dialog-status')).toContainText(
        t(locale, 'xslt.result.transformError'),
        { timeout: 60_000 },
      );
      await expect(page.locator('#xslt-diagnostics li').first()).toContainText('nofn');
      await expectNoAxeViolations(page, `${locale}:xslt-dialog-error`);

      // Include + document() literal + parameter with an apostrophe and CJK text.
      await page.locator('#xslt-clear').click();
      await page
        .locator('#xslt-files-input')
        .setInputFiles([
          file('main.xsl', MAIN_XSL),
          file('inc.xsl', INC_XSL),
          file('data.xml', DATA_XML),
        ]);
      await expect(page.locator('#xslt-root-select')).toHaveValue(/main\.xsl|inc\.xsl/);
      await page.locator('#xslt-root-select').selectOption('main.xsl');
      await page.locator('#xslt-params').fill("title=It's 日本語");
      await page.locator('#xslt-run').click();
      await expect(dialog).not.toBeVisible({ timeout: 60_000 });

      // The result is open in a new tab (the source tab is untouched).
      await expect.poll(() => readEditorText(page)).toContain('<i>a</i><i>b</i>');
      const output = await readEditorText(page);
      expect(output).toContain(`title="It's 日本語"`);
      expect(output).toContain('<d>data</d>');
      await expect(
        page.locator('.tab-label, [role="tab"]').filter({ hasText: 'result.xml' }).first(),
      ).toBeVisible();
      await expectNoAxeViolations(page, `${locale}:xslt-result-tab`);
      await assertCleanPage(collectors);
    });

    test('transforms with a Project stylesheet that includes a Project file', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval (see xsd.spec.ts)',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);
      test.skip(!(await hasJspi(page)), 'XSLT engine needs WebAssembly JSPI');

      await page.locator('#project-button').click();
      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Demo');
      await page.locator('#explorer-create-button').click();
      await page
        .locator('#explorer-files-input')
        .setInputFiles([
          file('doc.xml', '<root><item>x</item></root>'),
          file('main.xsl', MAIN_XSL),
          file('inc.xsl', INC_XSL),
          file('data.xml', DATA_XML),
        ]);
      await expect(page.locator('.explorer-item')).toHaveCount(4);
      await page.locator('.explorer-item', { hasText: 'doc.xml' }).click();
      await page.locator('#explorer-open-file-button').click();
      await expect(page.locator('[data-tab-id][aria-selected="true"]')).toContainText('doc.xml');

      await page.locator('#xslt-button').click();
      await expect(page.locator('#xslt-source-select')).toBeVisible();
      await page.locator('#xslt-source-select').selectOption('project');
      await expect(page.locator('#xslt-project-info')).toContainText('Demo');
      await page.locator('#xslt-project-select').selectOption('main.xsl');
      await page.locator('#xslt-params').fill('title=Saved');
      await expectNoAxeViolations(page, `${locale}:xslt-project-section`);

      // Save the current document, stylesheet, and parameters as a scenario, then run it later.
      await page.locator('#xslt-scenario-name').fill('Render doc');
      await page.locator('#xslt-scenario-save').click();
      await expect(page.locator('#xslt-dialog-status')).toContainText(
        t(locale, 'xslt.scenario.saved', { name: 'Render doc' }),
      );
      await expect(page.locator('#xslt-scenario-select option')).toHaveCount(1);
      await page.locator('#xslt-scenario-run').click();
      await expect(page.locator('dialog#xslt-dialog')).not.toBeVisible({ timeout: 60_000 });
      await expect.poll(() => readEditorText(page)).toContain('title="Saved"');

      expect(await readEditorText(page)).toContain('<i>x</i>');
      expect(await readEditorText(page)).toContain('<d>data</d>');
      await assertCleanPage(collectors);
    });
  });
}
