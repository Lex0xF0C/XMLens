import { expect, test } from '@playwright/test';
import {
  assertCleanPage,
  attachDiagnosticsCollectors,
  detectPlatformShortcuts,
  expectNoAxeViolations,
  t,
  type LocaleCode,
} from './helpers';

const LOCALES: readonly LocaleCode[] = ['en', 'ja'];

const XML = '<catalog><item id="1">Tea</item></catalog>';

/**
 * Stand-in for Braceglass at ../Braceglass/ on the same origin. It follows the receiving side of
 * the hand-off protocol (Braceglass docs/handoff.md) and prints what it received.
 */
const STUB_BRACEGLASS = `<!doctype html><html lang="en"><head><title>Braceglass stub</title></head>
<body><main><h1>Braceglass stub</h1><pre id="received">waiting</pre></main><script>
const origin = location.origin;
window.addEventListener('message', (event) => {
  if (event.origin !== origin || event.source !== window.opener) return;
  if (event.data && event.data.type === 'braceglass:open') {
    document.getElementById('received').textContent = JSON.stringify({
      hash: location.hash,
      version: event.data.version,
      name: event.data.name,
      mediaType: event.data.mediaType,
      mapping: event.data.mapping,
      text: event.data.text,
    });
  }
});
window.opener.postMessage({ type: 'braceglass:ready', version: 1 }, origin);
</script></body></html>`;

for (const locale of LOCALES) {
  test.describe(`XMLens hand-off to Braceglass (${locale})`, () => {
    test('sends the editor text to Braceglass in a new tab', async ({ page, context }) => {
      await context.route(/\/Braceglass\//, (route) =>
        route.fulfill({ contentType: 'text/html', body: STUB_BRACEGLASS }),
      );
      const collectors = await attachDiagnosticsCollectors(page);
      const shortcuts = await detectPlatformShortcuts(page);
      await page.goto(`./?lang=${locale}`);
      await page.locator('#cm-host .cm-content').click();
      await page.keyboard.press(`${shortcuts.mod}+a`);
      await page.keyboard.insertText(XML);

      const button = page.locator('#braceglass-button');
      await expect(button).toHaveText(t(locale, 'toolbar.openInBraceglass'));
      const popupPromise = context.waitForEvent('page');
      await button.click();
      const popup = await popupPromise;

      await expect(page.locator('#status-handoff')).toHaveText(
        t(locale, 'handoff.status.sent', { name: 'untitled.xml' }),
      );
      await expect(popup.locator('#received')).not.toHaveText('waiting');
      const received = JSON.parse((await popup.locator('#received').textContent()) ?? '{}') as {
        readonly hash: string;
        readonly version: number;
        readonly name: string;
        readonly mediaType: string;
        readonly mapping: string;
        readonly text: string;
      };
      expect(received).toEqual({
        hash: '#receive',
        version: 1,
        name: 'untitled.xml',
        mediaType: 'application/xml',
        mapping: 'jsonml',
        text: XML,
      });
      await expectNoAxeViolations(page, `${locale}:braceglass-handoff`);
      await popup.close();
      await assertCleanPage(collectors);
    });
  });
}
