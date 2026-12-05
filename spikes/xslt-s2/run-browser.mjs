// Spike S2 browser run: each engine in a module Worker under the app CSP (script-src 'self'
// 'wasm-unsafe-eval'), served WITHOUT COOP/COEP headers (GitHub Pages cannot send them).
// Every case/perf scenario gets a fresh page, so a hang is a timeout, not a stuck run.
// Usage: node spikes/xslt-s2/run-browser.mjs [engine ...]   (XMLENS_CHROMIUM=<binary> if needed)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build as viteBuild } from 'vite';
import { cases, PERF_RUNS } from './cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '.spike-dist');
await viteBuild({
  configFile: false,
  logLevel: 'silent',
  root: path.join(here, 'browser'),
  base: './',
  build: { outDir, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 99999 },
  worker: {
    format: 'es',
    rollupOptions: { output: { entryFileNames: 'assets/[name]-[hash].js' } },
  },
});

const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self';";
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const file = path.join(outDir, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!file.startsWith(outDir)) return void res.writeHead(403).end();
  try {
    res.writeHead(200, {
      'content-type': types[path.extname(file)] ?? 'application/octet-stream',
      'content-security-policy': CSP,
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const executablePath = process.env.XMLENS_CHROMIUM;
const browser = await chromium.launch(
  executablePath ? { executablePath, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] },
);
const engines =
  process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['xsltjs', 'libxslt', 'pretext'];
const TIMEOUT = 30000;

async function one(engine, mode, arg, extra = '') {
  const page = await browser.newPage();
  const requests = [];
  const messages = [];
  page.on('request', (r) => requests.push(r.url().replace(origin, '')));
  page.on('console', (m) => messages.push(`${m.type()}: ${m.text().slice(0, 160)}`));
  page.on('pageerror', (e) => messages.push(`pageerror: ${String(e).slice(0, 160)}`));
  await page.goto(
    `${origin}/?engine=${engine}&mode=${mode}&arg=${encodeURIComponent(arg ?? '')}${extra}`,
  );
  const result = await page
    .waitForFunction(() => globalThis.__spikeResult, null, { timeout: TIMEOUT })
    .then((h) => h.jsonValue())
    .catch(() => ({ hang: true }));
  await page.close();
  const external = requests.filter((u) => !u.startsWith('/'));
  return { result, external, messages: messages.slice(0, 4) };
}

// Guard-off probe: what the raw package does with document('http://…') under the app CSP.
async function probeNoGuard(engine) {
  const r = await one(engine, 'corpus', 'sec-document-http', '&noguard=1');
  return {
    external: r.external,
    messages: r.messages,
    result: r.result.ok ? r.result.out.results[0] : r.result,
  };
}

const report = { browser: `chromium ${browser.version()}`, csp: CSP, engines: {} };
for (const engine of engines) {
  const rep = { cases: {}, perf: {} };
  const first = await one(engine, 'corpus', cases[0].id);
  rep.start = {
    ok: first.result.ok,
    isolated: first.result.isolated,
    sab: first.result.sab,
    jspi: first.result.jspi,
    error: first.result.error ?? (first.result.hang ? 'hang' : undefined),
    messages: first.messages,
  };
  if (first.result.ok) {
    for (const c of cases) {
      const r = await one(engine, 'corpus', c.id);
      rep.cases[c.id] = r.result.ok
        ? { ...r.result.out.results[0], external: r.external }
        : {
            pass: false,
            problems: [
              r.result.hang
                ? `TIMEOUT ${TIMEOUT} ms`
                : (r.result.error ?? r.result.fatal ?? 'no result'),
            ],
          };
    }
    for (const [id] of PERF_RUNS) {
      const r = await one(engine, 'perf', id);
      rep.perf[id] = r.result.ok
        ? r.result.out
        : { failed: r.result.hang ? `TIMEOUT ${TIMEOUT} ms` : (r.result.error ?? 'no result') };
    }
    if (engine !== 'xsltjs') rep.noGuardProbe = await probeNoGuard(engine);
    const all = Object.values(rep.cases);
    rep.passed = all.filter((v) => v.pass).length;
    rep.total = all.length;
  }
  report.engines[engine] = rep;
}
await browser.close();
server.close();
console.log(JSON.stringify(report, null, 2));
