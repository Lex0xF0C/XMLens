# Spike S3: Schematron interpreter prototype on the core XPath engine

Feasibility prototype for `docs/adr/0020-schematron-approach-spike-s3.md`: parses ISO Schematron (`schema`, `ns`, `let`,
`phase`, `pattern` incl. abstract/`is-a`, `rule`, `assert`/`report`, `diagnostics`, message `value-of`/`name`) and runs it
on `packages/core/src/xpath` (self-written XPath 1.0). Spike code only: **not** imported by the app, no new dependency.

```
node spikes/schematron-s3/run.mjs [--sizes=200,1000,2000]
```

`run.mjs` bundles the prototype with Vite (SSR) and applies a build-time patch to a copy of `xpath1Eval.ts` inside the
bundle to give the evaluator XPath variables (needed for `let`); the repository file is unchanged. Fixtures
(`fixtures.mjs`) are synthetic and self-written. `results/` holds the raw output recorded in the ADR.
