import { expect, test } from '@playwright/test';

test.describe('XMLens offline support', () => {
  test('keeps working after the network is cut once the service worker is installed', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'Offline reload with a service worker is verified in Chromium only (ADR-0021); Firefox/WebKit emulation of setOffline is unreliable',
    );
    await page.goto('./?sw=1');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // Wait until the worker controls the page (it claims clients after activation).
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    // Every precached build output must be in the cache before going offline.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const names = (await caches.keys()).filter((n) => n.startsWith('xmlens-'));
          const cache = names[0] === undefined ? undefined : await caches.open(names[0]);
          return cache === undefined ? 0 : (await cache.keys()).length;
        }),
      )
      .toBeGreaterThan(5);

    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('#cm-host .cm-content')).toBeVisible();
    await expect(page.locator('footer.status-bar')).toBeVisible();
    await context.setOffline(false);
  });
});
