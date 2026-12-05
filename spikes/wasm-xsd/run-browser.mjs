// Spike S4 browser check: Chromium, module Worker + WASM under the app's CSP, with and without
// 'wasm-unsafe-eval'. Usage: node spikes/wasm-xsd/run-browser.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build as viteBuild } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '.spike-dist', 'browser');
await viteBuild({
  configFile: false,
  logLevel: 'silent',
  root: path.join(here, 'browser'),
  base: './',
  build: { outDir, emptyOutDir: true, target: 'es2022' },
  worker: { format: 'es' },
});

const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self';";
const variants = {
  'app-csp-unchanged': APP_CSP,
  'app-csp-plus-wasm-unsafe-eval': APP_CSP.replace(
    "script-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
  ),
};
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
};
let activeCsp = APP_CSP;
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const file = path.join(outDir, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!file.startsWith(outDir)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': types[path.extname(file)] ?? 'application/octet-stream',
      'content-security-policy': activeCsp,
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// Set XMLENS_CHROMIUM to an existing Chromium binary when Playwright's own download is absent.
const executablePath = process.env.XMLENS_CHROMIUM;
const browser = await chromium.launch(
  executablePath ? { executablePath, args: ['--no-sandbox'] } : {},
);
const report = { browser: `chromium ${browser.version()}`, variants: {} };
for (const [name, csp] of Object.entries(variants)) {
  activeCsp = csp;
  const page = await browser.newPage();
  const messages = [];
  const requests = [];
  page.on('console', (m) => messages.push(`${m.type()}: ${m.text().slice(0, 200)}`));
  page.on('pageerror', (e) => messages.push(`pageerror: ${String(e).slice(0, 200)}`));
  page.on('request', (r) => requests.push(r.url().replace(origin, '')));
  await page.goto(origin, { waitUntil: 'load' });
  const result = await page
    .waitForFunction(() => globalThis.__spikeResult, null, { timeout: 30000 })
    .then((h) => h.jsonValue())
    .catch(() => 'no result');
  report.variants[name] = { csp, result, messages: messages.slice(0, 8), requests };
  await page.close();
}
await browser.close();
server.close();
console.log(JSON.stringify(report, null, 2));
