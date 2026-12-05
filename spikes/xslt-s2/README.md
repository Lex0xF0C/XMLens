# Spike S2: XSLT 1.0 engine candidates

Measures XSLT 1.0 engines behind a ResourceBundle-style snapshot (see `docs/adr/0019-xslt-1-engine-spike-s2.md`).
Candidates are installed **only here** (`package.json` and lockfile in this folder): not a workspace, not in the root
dependency graph. Nothing in this folder ships in the app. No SaxonJS / `xslt3` file or dependency is involved.

```
npm ci --prefix spikes/xslt-s2
node spikes/xslt-s2/run-node.mjs                 # pure-JS candidate in Node (one child process per case, 30 s kill)
# Chromium, module Worker, app CSP incl. 'wasm-unsafe-eval', no COOP/COEP (set XMLENS_CHROMIUM if needed):
node spikes/xslt-s2/run-browser.mjs [xsltjs libxslt pretext]
```

- `cases.mjs`: self-written XSLT 1.0 conformance sample (20 cases incl. security and limit cases) and performance runs.
- `runner.mjs`: shared judge. `engines/`: adapters. `browser/`: Worker entry points.
- `results/`: raw output of the runs recorded in the ADR.
