import { expect, test } from '@playwright/test';
import { zipSync, unzipSync } from 'fflate';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const bytesOf = (text: string): Uint8Array => Uint8Array.from(encodeUtf8Bytes(text));

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens Project ZIP import/export (${locale})`, () => {
    test('imports a ZIP, rejects hostile paths, and exports identical bytes', async ({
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

      const a = bytesOf('<a>こんにちは</a>');
      const zip = zipSync({
        'demo/a.xml': a,
        'demo/dir/b.xml': bytesOf('<b/>'),
        'demo/../../evil.xml': bytesOf('<evil/>'),
      });
      await page
        .locator('#explorer-zip-input')
        .setInputFiles(buildInputFilePayload('demo.zip', Array.from(zip), 'application/zip'));
      await expect(page.locator('.explorer-item', { hasText: 'a.xml' })).toBeVisible();
      await expect(page.locator('.explorer-item', { hasText: 'evil.xml' })).toHaveCount(0);
      await expectNoAxeViolations(page, `${locale}:zip-import`);

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#explorer-export-zip-button').click(),
      ]);
      const chunks: number[] = [];
      for await (const chunk of await download.createReadStream()) {
        chunks.push(...(chunk as Uint8Array));
      }
      const exported = unzipSync(Uint8Array.from(chunks));
      expect(Array.from(exported['a.xml'] ?? [])).toEqual(Array.from(a));
      expect(Object.keys(exported)).toContain('dir/b.xml');
      expect(Object.keys(exported)).not.toContain('evil.xml');

      // A non-ZIP payload is rejected with a localized message.
      await page
        .locator('#explorer-zip-input')
        .setInputFiles(
          buildInputFilePayload(
            'bad.zip',
            encodeUtf8Bytes('this is not a zip archive at all, really'),
            'application/zip',
          ),
        );
      await expect(page.locator('.explorer-status')).toContainText(
        t(locale, 'explorer.zipError.not-a-zip'),
      );

      // An archive without files reports that nothing was importable instead of staying silent.
      await page
        .locator('#explorer-zip-input')
        .setInputFiles(
          buildInputFilePayload('empty.zip', Array.from(zipSync({})), 'application/zip'),
        );
      await expect(page.locator('.explorer-status')).toContainText(
        t(locale, 'explorer.status.importNothing'),
      );
      await assertCleanPage(collectors);
    });
  });
}
