// Spike S2, Node run of the pure-JS candidate (the WASM candidates are browser-only, see
// run-browser.mjs). Each case runs in its own child process with a hard timeout, because an engine
// without resource limits may never return. Usage: node spikes/xslt-s2/run-node.mjs
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cases, PERF_RUNS } from './cases.mjs';
import { runCorpus, runPerf } from './runner.mjs';
import { xsltjsEngine } from './engines/xsltjs.mjs';

const TIMEOUT_MS = 30000;
const args = process.argv.slice(2);
const caseArg = args.find((a) => a.startsWith('--case='));

if (caseArg !== undefined) {
  const id = caseArg.slice('--case='.length);
  const out = PERF_RUNS.some((r) => r[0] === id)
    ? await runPerf(xsltjsEngine, id)
    : await runCorpus(xsltjsEngine, { only: [id] });
  console.log(JSON.stringify(out));
} else {
  const self = fileURLToPath(import.meta.url);
  const report = { engine: xsltjsEngine.name, node: process.version, cases: {}, perf: {} };
  for (const id of [...cases.map((c) => c.id), ...PERF_RUNS.map((r) => r[0])]) {
    const t = performance.now();
    const r = spawnSync(process.execPath, [self, `--case=${id}`], {
      encoding: 'utf8',
      timeout: TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    });
    const ms = Math.round(performance.now() - t);
    if (r.error !== undefined || r.status !== 0) {
      const killed = r.error?.code === 'ETIMEDOUT';
      const what = killed
        ? `TIMEOUT after ${TIMEOUT_MS} ms (process killed)`
        : `crash: ${
            (r.stderr ?? '')
              .split('\n')
              .find((l) => /Error|error/.test(l))
              ?.slice(0, 160) ?? r.status
          }`;
      if (PERF_RUNS.some((r) => r[0] === id)) report.perf[id] = { failed: what };
      else report.cases[id] = { pass: false, hang: killed, problems: [what], ms };
      continue;
    }
    const s = JSON.parse(r.stdout.trim().split('\n').pop());
    if (PERF_RUNS.some((r) => r[0] === id)) report.perf[id] = s;
    else report.cases[id] = s.results[0];
  }
  const all = Object.entries(report.cases);
  report.passed = all.filter(([, v]) => v.pass).length;
  report.total = all.length;
  console.log(JSON.stringify(report, null, 2));
}
