import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  expectNoAxeViolations,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

for (const locale of LOCALES) {
  test.describe(`XMLens live folder Project (${locale})`, () => {
    test('opens a folder, writes through to it, and reconnects after reload', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'File System Access picker exists only in Chromium');
      const collectors = await attachDiagnosticsCollectors(page);
      // Headless runs cannot show the native picker, so a stub returns a private OPFS directory
      // (the same FileSystemDirectoryHandle interface) that already holds one document.
      await page.addInitScript(() => {
        const pickerHost = window as unknown as { showDirectoryPicker: () => Promise<unknown> };
        pickerHost.showDirectoryPicker = async () => {
          const root = await navigator.storage.getDirectory();
          const dir = await root.getDirectoryHandle('xmlens-e2e-folder', { create: true });
          const file = await dir.getFileHandle('seed.xml', { create: true });
          const writable = await file.createWritable();
          await writable.write(new TextEncoder().encode('<seed>こんにちは</seed>'));
          await writable.close();
          return dir;
        };
      });
      await page.goto(`./?lang=${locale}`);
      await page.locator('#project-button').click();

      await page.locator('#explorer-open-folder-button').click();
      await expect(page.locator('.explorer-item', { hasText: 'seed.xml' })).toBeVisible();
      await expectNoAxeViolations(page, `${locale}:folder-project`);

      // Writes go straight to the folder (profile pack copied under profiles/generic/).
      await page.locator('#explorer-profile-select').selectOption('generic');
      await page.locator('#explorer-add-profile-button').click();
      await expect(page.locator('.explorer-item', { hasText: 'items.xsd' })).toBeVisible();
      const onDisk = await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('xmlens-e2e-folder');
        const profiles = await dir.getDirectoryHandle('profiles');
        const generic = await profiles.getDirectoryHandle('generic');
        const samples = await generic.getDirectoryHandle('samples');
        const file = await (await samples.getFileHandle('items.xsd')).getFile();
        return file.size;
      });
      expect(onDisk).toBeGreaterThan(0);

      // The folder Project and its handle survive a reload.
      await page.reload();
      await expect(page.locator('.explorer-item', { hasText: 'seed.xml' })).toBeVisible();
      await assertCleanPage(collectors);
    });
  });
}
