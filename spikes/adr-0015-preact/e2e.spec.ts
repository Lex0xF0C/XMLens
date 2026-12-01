import { expect, test } from '@playwright/test';

for (const variant of ['plain', 'preact']) {
  test(`${variant}: ShadowRoot styles, keyboard, state, and CSP`, async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') violations.push(message.text());
    });
    await page.addInitScript(() => {
      window.addEventListener('securitypolicyviolation', (event) => {
        (window as Window & { __cspViolations?: string[] }).__cspViolations ??= [];
        (window as Window & { __cspViolations?: string[] }).__cspViolations?.push(
          `${event.violatedDirective}: ${event.blockedURI}`,
        );
      });
    });

    await page.goto(`/${variant}/`);
    const host = page.locator('#app');
    const tree = host.locator('[role="tree"]');
    const items = tree.locator('[role="treeitem"]');

    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveCSS('display', 'block');
    await expect(items.nth(0)).toHaveCSS('padding-top', '4px');
    await expect(items.nth(0)).toHaveAttribute('aria-selected', 'true');

    await items.nth(0).focus();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(items.nth(1)).toBeFocused();

    await host.getByRole('button').click();
    await expect(host.locator('[aria-live="polite"]')).toHaveText('Selected: entry');

    const cspViolations = await page.evaluate(
      () => (window as Window & { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    expect(cspViolations).toEqual([]);
    expect(violations).toEqual([]);
  });
}
