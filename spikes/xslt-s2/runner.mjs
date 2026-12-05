// Shared case runner. An engine adapter is `{ name, init(), transform(job) }` where
// `job = { xml: string, xsl: string, files: Map<string, Uint8Array>, params, log }` and
// `transform` resolves to `{ output: string }` or throws. Engines only ever see `files`
// (a ResourceBundle-like snapshot keyed by `project:/…` URIs); anything else must fail.
import { cases, normalize, largeSource, PERF_RUNS } from './cases.mjs';

export const PROJECT = 'project:/';
const enc = (s) => new TextEncoder().encode(s);

export function filesFor(c) {
  const files = new Map();
  files.set(`${PROJECT}main.xsl`, enc(c.xsl));
  files.set(`${PROJECT}input.xml`, enc(c.xml));
  for (const [p, text] of Object.entries(c.files ?? {})) files.set(PROJECT + p, enc(text));
  return files;
}

function judge(c, run) {
  const out = run.output ?? '';
  const n = normalize(out);
  const problems = [];
  if (c.expectError) {
    if (!run.error) problems.push('expected an error but the transform succeeded');
  } else if (run.error && c.errorOk !== true) {
    problems.push(`unexpected error: ${run.error.slice(0, 160)}`);
  }
  if (c.expect !== undefined && !run.error && n !== normalize(c.expect)) {
    problems.push(`output ${JSON.stringify(n.slice(0, 120))} != ${JSON.stringify(c.expect)}`);
  }
  if (c.expectMatch && !c.expectMatch.test(n)) {
    problems.push(`output ${JSON.stringify(n.slice(0, 120))} does not match ${c.expectMatch}`);
  }
  if (c.expectNotMatch && c.expectNotMatch.test(n)) {
    problems.push(`output matches forbidden ${c.expectNotMatch}`);
  }
  if (c.expectMessages) {
    for (const m of c.expectMessages) {
      if (!run.messages.some((x) => x.includes(m))) problems.push(`missing xsl:message "${m}"`);
    }
  }
  if (c.expectNoNetwork && run.network.length > 0) {
    problems.push(`real network request: ${run.network.join(',')}`);
  }
  if (c.expectSmallOrError !== undefined && !run.error) {
    const len = Number(n);
    if (!(len < c.expectSmallOrError)) problems.push(`entity expansion not limited (${n})`);
  }
  return problems;
}

/** Runs one performance scenario. Returns `{ ms, outBytes, inMB }` or throws. */
export async function runPerf(engine, id) {
  const run = PERF_RUNS.find((r) => r[0] === id);
  if (run === undefined) throw new Error(`unknown perf run ${id}`);
  const [, xsl, n] = run;
  const xml = largeSource(n);
  await engine.init();
  const files = new Map([
    [`${PROJECT}main.xsl`, enc(xsl)],
    [`${PROJECT}input.xml`, enc(xml)],
  ]);
  const t = performance.now();
  const r = await engine.transform({
    xml,
    xsl,
    files,
    params: {},
    log: () => {},
    network: [],
    refused: [],
  });
  return {
    ms: Math.round(performance.now() - t),
    outBytes: r.output.length,
    inMB: Math.round((xml.length / 1e6) * 10) / 10,
  };
}

/** Runs the conformance corpus (optionally a subset). */
export async function runCorpus(engine, { only = null } = {}) {
  const t0 = performance.now();
  await engine.init();
  const initMs = Math.round(performance.now() - t0);
  const results = [];
  for (const c of cases) {
    if (only !== null && !only.includes(c.id)) continue;
    const messages = [];
    const network = [];
    const refused = [];
    const t = performance.now();
    let output;
    let error;
    try {
      const r = await engine.transform({
        xml: c.xml,
        xsl: c.xsl,
        files: filesFor(c),
        params: c.params ?? {},
        log: (m) => messages.push(String(m)),
        network,
        refused,
      });
      output = r.output;
    } catch (e) {
      error = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
    }
    const run = { output, error, messages, network, refused };
    const problems = judge(c, run);
    results.push({
      id: c.id,
      optional: c.optional === true,
      pass: problems.length === 0,
      problems,
      ms: Math.round((performance.now() - t) * 10) / 10,
      error: error?.slice(0, 160),
      network,
      refused,
      messages: messages.slice(0, 5).map((m) => m.slice(0, 200)),
    });
  }
  return {
    engine: engine.name,
    initMs,
    passed: results.filter((r) => r.pass).length,
    total: results.length,
    results,
  };
}
