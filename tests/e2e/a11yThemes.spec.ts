import { expect, test } from '@playwright/test';
import {
  attachDiagnosticsCollectors,
  assertCleanPage,
  expectNoAxeViolations,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];
const THEMES = ['dark', 'high-contrast'] as const;

const SCHEMA = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="root"><xs:complexType><xs:sequence>
    <xs:element name="n" type="xs:int"/>
  </xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

/** Toolbar buttons that open a dialog; each dialog is audited in non-default themes. */
const DIALOG_OPENERS: readonly string[] = [
  '#xsd-button',
  '#dtd-button',
  '#schematron-button',
  '#xslt-button',
  '#diagram-button',
  '#diff-button',
  '#psearch-button',
  '#explorer-open-button',
  '#schema-ref-open',
  '#about-button',
  '#save-button',
];

const SIDE_TABS: readonly string[] = [
  '#side-tab-outline',
  '#side-tab-stats',
  '#side-tab-treemap',
  '#side-tab-xpath',
  '#side-tab-diagnostics',
];

for (const locale of LOCALES) {
  for (const theme of THEMES) {
    test.describe(`XMLens dialogs and panes under ${theme} theme (${locale})`, () => {
      test('pass axe WCAG 2.2 AA', async ({ page, browserName }) => {
        test.skip(
          browserName === 'firefox',
          'Firefox e2e is limited to non-axe flows by maintainer approval (ADR-0006)',
        );
        const collectors = await attachDiagnosticsCollectors(page);
        await page.goto(`./?lang=${locale}`);
        await page.locator('#theme-select').selectOption(theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        await page.locator('#cm-host .cm-content').click();
        await page.keyboard.insertText(SCHEMA);

        for (const tab of SIDE_TABS) {
          await page.locator(tab).click();
          await expectNoAxeViolations(page, `${locale}:${theme}:${tab}`);
        }

        await page.locator('#project-button').click();
        await expectNoAxeViolations(page, `${locale}:${theme}:project-pane`);
        await page.locator('#project-button').click();

        for (const opener of DIALOG_OPENERS) {
          await page.locator(opener).click();
          await expect(page.locator('dialog[open]')).toBeVisible();
          await expectNoAxeViolations(page, `${locale}:${theme}:${opener}`);
          await page.keyboard.press('Escape');
          await expect(page.locator('dialog[open]')).toHaveCount(0);
        }

        await assertCleanPage(collectors);
      });
    });
  }
}
