import { expect, test, type Page } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];
const MIB = 1024 * 1024;

interface FilePayload {
  readonly name: string;
  readonly mimeType: string;
  readonly buffer: unknown;
}

/** Builds a deterministic well-formed catalog of roughly `targetBytes` bytes (ASCII, ~1 KiB items). */
function buildCatalogPayload(name: string, targetBytes: number): FilePayload {
  const globalWithBuffer = globalThis as unknown as {
    readonly Buffer?: { from(data: string): unknown };
  };
  if (!globalWithBuffer.Buffer) {
    throw new Error('Node Buffer global is unavailable in Playwright runner.');
  }
  const filler = '0123456789abcdef'.repeat(64);
  const itemBytes = `  <item n="000000">${filler}</item>\n`.length;
  const itemCount = Math.ceil(targetBytes / itemBytes);
  const parts: string[] = ['<?xml version="1.0" encoding="UTF-8"?>\n<catalog>\n'];
  for (let i = 0; i < itemCount; i += 1) {
    parts.push(`  <item n="${String(i).padStart(6, '0')}">${filler}</item>\n`);
  }
  parts.push('</catalog>\n');
  return {
    name,
    mimeType: 'application/xml',
    buffer: globalWithBuffer.Buffer.from(parts.join('')),
  };
}

async function openPayload(page: Page, payload: FilePayload): Promise<void> {
  await page.locator('input.hidden-file-input').setInputFiles(payload as never);
}

for (const locale of LOCALES) {
  test.describe(`XMLens large document tiers (${locale})`, () => {
    test('opens a Large-tier (5-20 MiB) file with full features and statistics', async ({
      page,
      browserName,
    }) => {
      test.setTimeout(120_000);
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await openPayload(page, buildCatalogPayload('large.xml', 6 * MIB));
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.wellFormed'),
        { timeout: 90_000 },
      );
      await expect(page.locator('#save-button')).toBeEnabled();
      await expect(page.locator('#format-button')).toBeEnabled();

      await page.locator('#side-tab-stats').click();
      await expect(page.locator('#stats-tabpanel .stats-summary-grid')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.locator('#stats-tabpanel .stats-summary-grid')).toContainText(
        t(locale, 'stats.summary.elements'),
      );
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:large-tier`);
      }
      await assertCleanPage(collectors);
    });

    test('opens a Huge-tier (>20 MiB) file read-only with streaming statistics only', async ({
      page,
      browserName,
    }) => {
      test.setTimeout(180_000);
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      await openPayload(page, buildCatalogPayload('huge.xml', 21 * MIB));
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.hugeReadOnly'),
        { timeout: 90_000 },
      );
      await expect(page.locator('.diag-message').first()).toContainText(
        t(locale, 'preview.hugeReadOnly', { sizeMb: 21, limitMb: 20 }),
      );
      for (const id of ['#save-button', '#format-button']) {
        await expect(page.locator(id)).toBeDisabled();
      }

      await page.locator('#side-tab-stats').click();
      await expect(page.locator('#stats-tabpanel .stats-summary-grid')).toBeVisible({
        timeout: 120_000,
      });
      await expect(page.locator('#stats-tabpanel .stats-summary-grid')).toContainText(
        t(locale, 'stats.summary.elements'),
      );

      await page.locator('#side-tab-outline').click();
      await expect(page.locator('#outline-tabpanel')).toContainText(
        t(locale, 'outline.tooLarge', { limitMb: 20 }),
      );
      if (browserName !== 'firefox') {
        await expectNoAxeViolations(page, `${locale}:huge-tier`);
      }
      await assertCleanPage(collectors);
    });

    test('refuses files above the 50 MiB hard cap', async ({ page }) => {
      test.setTimeout(120_000);
      const collectors = await attachDiagnosticsCollectors(page);
      await page.goto(`./?lang=${locale}`);

      // Playwright cannot upload buffers above 50 MB, so build the File inside the page.
      await page.evaluate((size) => {
        const input = document.querySelector<HTMLInputElement>('input.hidden-file-input');
        if (!input) {
          throw new Error('file input not found');
        }
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([new Uint8Array(size)], 'too-big.xml', { type: 'application/xml' }),
        );
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, 51 * MIB);
      await expect(page.locator('footer.status-bar')).toContainText(
        t(locale, 'statusBar.tooLarge'),
        { timeout: 90_000 },
      );
      await expect(page.locator('.diag-message').first()).toContainText(
        t(locale, 'preview.tooLarge', { limitMb: 50 }),
      );
      await assertCleanPage(collectors);
    });
  });
}
