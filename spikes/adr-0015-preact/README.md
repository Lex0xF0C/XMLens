# ADR-0015 isolated bundle and compatibility spike

This spike is deliberately outside `packages/app`. It compares equivalent, minimal XML-outline interaction harnesses:

- Plain TypeScript DOM baseline
- Preact 11 + Signals 2

Both render the same three-item ARIA tree inside a `ShadowRoot`, support ArrowUp/ArrowDown selection, and expose a state-change button. The same external stylesheet is loaded into each ShadowRoot through a same-origin `<link>`; no inline style element or inline style attribute is used. Both harnesses use the production app's strict CSP policy. This spike does not migrate or modify the application.

## Run locally

From this directory:

```sh
npm install
npx playwright install chromium firefox webkit
npm run test:e2e
npm run measure
```

The browser tests verify both variants in Chromium, Firefox, and WebKit:

1. The outline is rendered inside the host's ShadowRoot and the shared stylesheet is applied.
2. ArrowUp / ArrowDown moves focus and updates `aria-selected`.
3. The button updates the selected item and live status.
4. No CSP violations or browser console errors occur.

The measurement script reports minified production JS and CSS raw/gzip byte counts, using Node gzip level 9. It emits one JSON array with per-file, per-type, and total sizes so CI can archive and compare the results. The plain-vs-Preact harness delta is the comparable framework-overhead signal. The ADR's existing application baseline is contextual only; this isolated harness is not a full application migration build.

## CI and reproducibility

The dedicated workflow runs the two production builds, records the JSON measurement, and executes the compatibility tests in all three browser engines. It uploads the measurement, generated npm lockfile, Playwright HTML report, and test results as a 30-day artifact, including on failure.

The spike dependencies are isolated from the root workspace and root lockfile. Direct dependency versions are exact. The workflow currently generates the spike lockfile during CI and archives it; transitive dependency resolution is therefore recorded per run but is not yet pinned across runs. A committed spike lockfile and `npm ci` are the remaining reproducibility improvement once a lockfile can be generated and reviewed. No SaxonJS-related dependency or file is introduced.
