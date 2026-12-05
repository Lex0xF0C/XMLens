/**
 * Registers the offline service worker (ADR-0021) in production builds only. Automated browsers
 * (`navigator.webdriver`) skip it unless `?sw=1` is present, so the test suites keep their
 * network-based behavior by default.
 */
export function registerOfflineSupport(): void {
  const env = (import.meta as { readonly env?: { readonly PROD?: boolean } }).env;
  if (env?.PROD !== true || !('serviceWorker' in navigator)) {
    return;
  }
  const forced = new URLSearchParams(window.location.search).get('sw') === '1';
  if (navigator.webdriver && !forced) {
    return;
  }
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch(() => {
      // Offline support is optional; the app works without it.
    });
  });
}
