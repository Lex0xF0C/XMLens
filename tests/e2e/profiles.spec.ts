import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens profile packs (${locale})`, () => {
    test('adds a pack to the Project and names the schema the user must supply', async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === 'firefox',
        'Firefox e2e is limited to non-axe flows by maintainer approval',
      );
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#project-button').click();

      await expect(page.locator('#explorer-profile-select option')).toHaveCount(5);
      await page.locator('#explorer-profile-select').selectOption('akn');
      await page.locator('#explorer-add-profile-button').click();

      await expect(page.locator('.explorer-item', { hasText: 'akn-checks.sch' })).toBeVisible();
      await expect(page.locator('.explorer-item', { hasText: 'sample-act.xml' })).toBeVisible();
      await expect(page.locator('.explorer-status')).toContainText('akomantoso30.xsd');
      await expectNoAxeViolations(page, `${locale}:profile-pack`);

      // A pack without a third-party schema says nothing about supplying one.
      await page.locator('#explorer-profile-select').selectOption('generic');
      await page.locator('#explorer-add-profile-button').click();
      await expect(page.locator('.explorer-item', { hasText: 'items.xsd' })).toBeVisible();
      await expect(page.locator('.explorer-status')).not.toContainText('.xsd,');
      await assertCleanPage(collectors);
      expect(t(locale, 'explorer.action.addProfile').length).toBeGreaterThan(0);
    });
  });
}
