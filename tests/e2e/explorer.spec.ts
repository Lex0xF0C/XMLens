import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  buildInputFilePayload,
  encodeUtf8Bytes,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const xmlFile = (name: string, body: string) => buildInputFilePayload(name, encodeUtf8Bytes(body));

for (const locale of LOCALES) {
  test.describe(`XMLens Project Explorer (${locale})`, () => {
    test('creates a project, imports files, marks a root, opens a file, and persists across reload', async ({
      page,
      browserName,
    }) => {
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      const projectBtn = page.locator('#project-button');
      const pane = page.locator('#explorer-pane');
      await expect(projectBtn).toHaveAttribute('aria-expanded', 'false');
      await expect(pane).toBeHidden();

      await projectBtn.click();
      await expect(projectBtn).toHaveAttribute('aria-expanded', 'true');
      await expect(pane).toBeVisible();
      await expect(page.locator('.explorer-empty')).toContainText(
        t(locale, 'explorer.empty.noProject'),
      );
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:explorer-empty`);
      }

      await page.locator('#explorer-new-button').click();
      await page.locator('#explorer-name-input').fill('Demo 日本語');
      await page.locator('#explorer-create-button').click();
      await expect(page.locator('.explorer-status')).toContainText(
        t(locale, 'explorer.status.created', { name: 'Demo 日本語' }),
      );
      await expect(page.locator('#explorer-project-select')).toHaveValue(/^p-/);

      await page
        .locator('#explorer-files-input')
        .setInputFiles([
          xmlFile('doc.xml', '<root><child/></root>'),
          xmlFile('types.xsd', '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>'),
        ]);
      await expect(page.locator('.explorer-status')).toContainText(
        t(locale, 'explorer.status.imported', { count: 2 }),
      );
      const items = page.locator('.explorer-item');
      await expect(items).toHaveCount(2);

      // Keyboard navigation and selection.
      await items.first().focus();
      await page.keyboard.press('ArrowDown');
      await expect(items.nth(1)).toBeFocused();
      await expect(items.nth(1)).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Home');
      await expect(items.first()).toBeFocused();

      // Mark doc.xml as root.
      await items.filter({ hasText: 'doc.xml' }).click();
      await page.locator('#explorer-root-button').click();
      await expect(items.filter({ hasText: 'doc.xml' })).toContainText(
        t(locale, 'explorer.role.root'),
      );
      await expect(items.filter({ hasText: 'types.xsd' })).toContainText(
        t(locale, 'explorer.kind.schema'),
      );
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:explorer-populated`);
      }

      // Open in an editor tab.
      await page.locator('#explorer-open-file-button').click();
      await expect(page.locator('[data-tab-id][aria-selected="true"]')).toContainText('doc.xml');

      await assertCleanPage(collectors);

      // Persist across reload.
      await page.reload();
      await expect(page.locator('#explorer-pane')).toBeVisible();
      await expect(page.locator('.explorer-item')).toHaveCount(2);
      await expect(page.locator('.explorer-item', { hasText: 'doc.xml' })).toContainText(
        t(locale, 'explorer.role.root'),
      );

      // Delete the project with confirmation.
      await page.locator('#explorer-delete-project-button').click();
      await page.locator('#explorer-confirm-yes-button').click();
      await expect(page.locator('.explorer-empty')).toContainText(
        t(locale, 'explorer.empty.noProject'),
      );

      // Firefox reports aborted worker loads from the reload itself as console errors; the page
      // was already asserted clean before the reload.
      if (browserName !== 'firefox') {
        await assertCleanPage(collectors);
      }
    });

    test('imports a folder, drops ignored directories, and collapses folders by keyboard', async ({
      page,
    }) => {
      await page.goto(`./?lang=${locale}`);
      await page.locator('#project-button').click();
      // Chromium, Firefox, and WebKit all report folder picks through File.webkitRelativePath, which
      // is read-only, so emulate the picker result and fire the same change event.
      await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('#explorer-folder-input');
        if (!input) {
          throw new Error('missing folder input');
        }
        const transfer = new DataTransfer();
        const files: readonly (readonly [string, string])[] = [
          ['proj/a.xml', '<a/>'],
          ['proj/schemas/b.xsd', '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>'],
          ['proj/.git/config', 'x'],
          ['proj/node_modules/m/c.xml', '<c/>'],
        ];
        for (const [path, body] of files) {
          const file = new File([body], path.split('/').pop() ?? path, { type: 'application/xml' });
          Object.defineProperty(file, 'webkitRelativePath', { value: path });
          transfer.items.add(file);
        }
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });

      await expect(page.locator('#explorer-project-select option')).toHaveText(['proj']);
      const folder = page.locator('.explorer-item.is-folder', { hasText: 'schemas' });
      await expect(folder).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.explorer-item', { hasText: 'b.xsd' })).toBeVisible();
      await expect(page.locator('.explorer-item', { hasText: 'config' })).toHaveCount(0);
      await expect(page.locator('.explorer-item', { hasText: 'c.xml' })).toHaveCount(0);
      await expect(page.locator('.explorer-status')).toContainText(
        t(locale, 'explorer.status.importedSkipped', { count: 2, skipped: 2 }),
      );

      await folder.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(folder).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.explorer-item', { hasText: 'b.xsd' })).toHaveCount(0);
    });
  });
}
