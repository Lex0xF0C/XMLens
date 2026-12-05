import { parseSchema, validate } from './schematron.mjs';
import { ABSTRACT_SCH, IDS_SCH, XSLT_ONLY_SCH, instance } from './fixtures.mjs';

const ms = (f) => {
  const t = performance.now();
  const r = f();
  return { r, ms: Math.round((performance.now() - t) * 10) / 10 };
};

export function runAll(sizes) {
  const report = { correctness: {}, perf: {} };
  const ids = parseSchema(IDS_SCH);
  const small = validate(ids, instance(40));
  report.correctness.ids = {
    fired: small.fired,
    dupAsserts: small.failures.filter((f) => f.id === 'dup').length,
    brokenRefs: small.failures.filter((f) => f.text.startsWith('Reference')).length,
    reportsNoHeading: small.failures.filter((f) => f.kind === 'successful-report').length,
    headingTooLong: small.failures.filter((f) => f.text === 'Heading too long.').length,
    sample: small.failures
      .slice(0, 3)
      .map((f) => ({ kind: f.kind, location: f.location, line: f.line, col: f.col, text: f.text })),
    diagnostics: small.diagnostics,
    expected: { dupAsserts: 6, brokenRefs: 2, reportsNoHeading: 1, headingTooLong: 1 },
  };
  const quick = validate(ids, instance(40), { phase: 'quick' });
  report.correctness.phase = {
    fired: quick.fired,
    failures: quick.failures.length,
    expected: 'only pattern structure (2)',
  };
  const abs = validate(
    parseSchema(ABSTRACT_SCH),
    instance(40).replace('eId="s9"', '').replace('<d:ref href="#s0"/>', '<d:ref/>'),
  );
  report.correctness.abstract = abs.failures.map((f) => f.text);
  const xo = validate(parseSchema(XSLT_ONLY_SCH), instance(12));
  report.correctness.xsltOnly = {
    failures: xo.failures.length,
    diagnostics: [...new Set(xo.diagnostics.map((d) => `${d.code}: ${d.detail.slice(0, 80)}`))],
  };
  for (const n of sizes) {
    const text = instance(n);
    const { r, ms: t } = ms(() => validate(ids, text, { maxOps: 5_000_000_000 }));
    report.perf[`${n} sections (${(text.length / 1e6).toFixed(2)} MB)`] = {
      ms: t,
      failures: r.failures.length,
      fired: r.fired,
    };
  }
  return report;
}
