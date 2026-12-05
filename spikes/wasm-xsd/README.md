# Spike S4: WASM XSD validation against a ResourceBundle

Measures `xmllint-wasm` and `libxml2-wasm` validating a multi-file XSD set whose bytes come only from a
`ResourceBundle` built by `@xmlens/project` (see `docs/adr/0018-wasm-xsd-validation-spike-s4.md`).

The candidates are installed **only here** (`package.json` and lockfile in this folder). They are not workspace
members and not root dependencies. Nothing in this folder ships in the app.

```
npm ci --prefix spikes/wasm-xsd
node spikes/wasm-xsd/run.mjs [--json] [--sizes=1,5,10] [--repeats=15] [--scale=0,25,100]
# Chromium + CSP check (set XMLENS_CHROMIUM when Playwright's browser download is absent):
node spikes/wasm-xsd/run-browser.mjs
npx tsc -p spikes/wasm-xsd/tsconfig.json   # typecheck (needs the install above; not part of `npm run check`)
```

Fixtures are generated in `harness.ts` (synthetic, no external origin). `results/` holds the raw output of the runs
recorded in the ADR.
