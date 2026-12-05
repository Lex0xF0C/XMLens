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
const file = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));

for (const locale of LOCALES) {
  test(`searches and replaces across Project files (${locale})`, async ({ page, browserName }) => {
    test.skip(
      browserName === 'firefox',
      'Firefox e2e is limited to non-axe flows by maintainer approval (axe crashes the page, ADR-0006); this test runs axe',
    );
    const collectors = await attachDiagnosticsCollectors(page);
    await page.goto(`./?lang=${locale}`);

    await page.locator('#psearch-button').click();
    await expect(page.locator('#psearch-project-info')).toContainText(
      t(locale, 'psearch.noProject'),
    );
    await page.locator('#psearch-find').fill('colour');
    await page.locator('#psearch-run').click();
    await expect(page.locator('#psearch-status')).toContainText(t(locale, 'psearch.noProject'));
    await page.locator('#psearch-close').click();

    await page.locator('#project-button').click();
    await page.locator('#explorer-new-button').click();
    await page.locator('#explorer-name-input').fill('Demo');
    await page.locator('#explorer-create-button').click();
    await page
      .locator('#explorer-files-input')
      .setInputFiles([
        file('a.xml', '<doc>\n  <p>colour one</p>\n  <p>Colour two</p>\n</doc>'),
        file('b.xml', '<doc><p>colourful</p><p>no match</p></doc>'),
        file('c.xml', '<doc><p>nothing</p></doc>'),
      ]);
    await expect(page.locator('.explorer-item')).toHaveCount(3);

    await page.locator('#psearch-button').click();
    await expect(page.locator('#psearch-project-info')).toContainText('Demo');
    await page.locator('#psearch-find').fill('colour');
    await page.locator('#psearch-case').check();
    await page.locator('#psearch-word').check();
    await page.locator('#psearch-run').click();
    await expect(page.locator('#psearch-status')).toContainText(
      t(locale, 'psearch.status.found', { matches: 1, files: 1, scanned: 3, skipped: 0 }),
    );
    await expectNoAxeViolations(page, `${locale}:psearch-results`);

    // Loosen the options: case-insensitive substring finds all three occurrences in two files.
    await page.locator('#psearch-case').uncheck();
    await page.locator('#psearch-word').uncheck();
    await page.locator('#psearch-run').click();
    await expect(page.locator('#psearch-status')).toContainText(
      t(locale, 'psearch.status.found', { matches: 3, files: 2, scanned: 3, skipped: 0 }),
    );

    // Leave b.xml out, then replace.
    await page.locator('#psearch-file-1').uncheck();
    await page.locator('#psearch-replace').fill('color');
    await page.locator('#psearch-replace-run').click();
    await expect(page.locator('#psearch-status')).toContainText(
      t(locale, 'psearch.status.replaced', { count: 2, files: 1 }),
    );

    await page.locator('#psearch-find').fill('colour');
    await page.locator('#psearch-run').click();
    await expect(page.locator('#psearch-status')).toContainText(
      t(locale, 'psearch.status.found', { matches: 1, files: 1, scanned: 3, skipped: 0 }),
    );

    // A match opens its file with the occurrence selected.
    await page.locator('#psearch-results .diag-item-btn').first().click();
    await expect(page.locator('#psearch-dialog-title')).not.toBeVisible();
    await expect(page.locator('[data-tab-id][aria-selected="true"]')).toContainText('b.xml');
    expect(await readEditorText(page)).toBe('<doc><p>colourful</p><p>no match</p></doc>');

    await assertCleanPage(collectors);
  });
}
