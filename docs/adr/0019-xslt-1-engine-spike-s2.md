# ADR-0019: Spike S2 — Default XSLT 1.0 Engine

- **Status:** Accepted (2026-12-05, maintainer): adopt `@pretextbook/libxslt-wasm` (about 520 KB gzip, lazy Worker), JSPI browser floor accepted (Chrome/Edge 137+, Firefox 153+, Safari 27+ per caniuse, unverified here), no CSP change. Implemented in `DEV-0066`: the dependency is pinned exactly in `packages/workers`, the engine runs in a lazy per-run Worker, and `scripts/notice-supplements/@pretextbook__libxslt-wasm/` carries the verbatim libxml2 and libxslt license texts that the npm tarball omits (appended to `THIRD_PARTY_NOTICES.md`).
- **Date:** 2026-12-05
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §5.5 / §8 (Spike S2) / §10 Open decision #9, `ADR-0002`, `ADR-0009`, `ADR-0018`, `AGENTS.md` §4.1.3, §4.2, §8, §11

## Context

The plan rules out the browser-native `XSLTProcessor` (being removed) and makes SaxonJS an optional, off-by-default plugin, so the default build needs its own XSLT 1.0 engine (M4, P0 spike / P1 feature). Requirements from `ADR-0009` and `AGENTS.md`: runs in a Worker, reads `xsl:include` / `xsl:import` / `document()` only from a prebuilt `ResourceBundle`, never reaches the network or host files, survives hostile input, works under the strict CSP (which already has `'wasm-unsafe-eval'` since `ADR-0018`), and stays within the dependency rules (MIT-class license, size > 100 KB gzip needs approval).

Candidates found on npm (all versions exact; licenses from `package.json`, **not** verified against the upstream repositories beyond that):

| Candidate                              | Kind                                                                                                                                                                 | License                 | Last publish      | Verdict input                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------- | --------------------------------------------------------------- |
| `@pretextbook/libxslt-wasm` 0.1.1      | libxslt + libxml2 + EXSLT, Emscripten WASM, fork of the next row                                                                                                     | MIT                     | 2026-07-16        | measured                                                        |
| `libxslt-wasm` 0.0.20                  | same family, original                                                                                                                                                | MIT                     | 2026-07-25        | measured                                                        |
| `xsltjs` 1.0.1                         | pure JavaScript (`@xmldom/xmldom` + `xpath`)                                                                                                                         | MIT                     | 2026-11-14        | measured                                                        |
| `xslt-polyfill` 1.0.38                 | libxslt WASM, but an `XSLTProcessor` polyfill: needs a DOM `Document`, loads resources with `fetch`, calls an internal `transform` export; no documented library API | BSD-3-Clause            | 2026-11-24        | not measured (main-thread DOM polyfill, undocumented internals) |
| `polyxslt` 1.1.1 / `xslt-bridge` 1.0.0 | pure-JS `XSLTProcessor` replacements for feed/sitemap stylesheets, DOM-bound; `polyxslt` documents itself as "not the complete language"                             | MIT                     | 2026-10 / 2026-09 | not measured (DOM-bound, partial)                               |
| `xslt-processor` 5.1.3                 | pure JS                                                                                                                                                              | **LGPL-3.0**            | 2026-11-08        | excluded by `AGENTS.md` §4.1.3                                  |
| `saxon-js` / `xslt3`                   | XSLT 3.0                                                                                                                                                             | Saxon-JS Public License | —                 | excluded from the default build (ADR-0002, `plugins:guard`)     |

## Method

`spikes/xslt-s2/` (isolated `package.json` and lockfile; not a workspace member, not in the root dependency graph, so `license:check`, notices and the root lockfile are untouched; no Saxon file or dependency).

- `cases.mjs`: 20 self-written cases judged against the XSLT 1.0 / XPath 1.0 specs (not against any engine): sort, modes and priorities, `xsl:key` + `generate-id()` grouping, `xsl:number` / `format-number` / `decimal-format`, recursion with params, string functions with CJK, `html` output method, namespaces / `copy-of` / attribute sets, `strip-space`, EXSLT `node-set`, `xsl:include` + `xsl:import` and `document()` served from the bundle, `xsl:message` (incl. `terminate="yes"`), two compile-error cases, and security / limit cases (`document('file:///…')`, `document('http://…')`, external entity and billion-laughs source, unbounded recursion). Six performance runs (plain templates and key-grouping, 1k to 100k records).
- `engines/` adapters hand every engine the same `project:/…` file map; anything else must fail. `run-node.mjs` (xsltjs, one child process per case, 30 s kill) and `run-browser.mjs` (Chromium 158 headless shell, module Worker, the app's exact CSP with `'wasm-unsafe-eval'`, **no** COOP/COEP headers because GitHub Pages cannot send them, a fresh page per case so hangs become timeouts).
- Raw results: `spikes/xslt-s2/results/browser-chromium.json`, `results/node-xsltjs.json`. Single machine, one run per scenario: order of magnitude, not budgets. **Firefox and WebKit were not run** (not available here).

Reproduce: `npm ci --prefix spikes/xslt-s2 && node spikes/xslt-s2/run-browser.mjs` (set `XMLENS_CHROMIUM` if Playwright's own browser is absent).

## Results

### Conformance sample and safety (Chromium, in a Worker)

|                                                             | `@pretextbook/libxslt-wasm`                                                                               | `libxslt-wasm`                                   | `xsltjs`                                                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Cases passed (of 20)                                        | **20**                                                                                                    | 19                                               | 19                                                                                               |
| Failure                                                     | none                                                                                                      | unbounded recursion never returns (30 s timeout) | no EXSLT (`exsl:node-set` unknown)                                                               |
| Unbounded recursion                                         | error (`RangeError`, stack)                                                                               | **hang**                                         | error                                                                                            |
| `document('http://…')`                                      | engine calls `fetch`; refused by the adapter; blocked by CSP even without the adapter (`Failed to fetch`) | same                                             | refused by our loader                                                                            |
| `document('file:///etc/passwd')`, external entity in source | no host data; unresolved                                                                                  | same                                             | no host data (an internal-subset entity declaration is rejected as an error: "entity not found") |
| Billion-laughs source                                       | stopped by libxml2 limits                                                                                 | same                                             | error (entities in the DTD are not supported at all)                                             |

### Performance (Chromium Worker, medians of one run)

| Scenario (records / source size) | `@pretextbook` fork | `libxslt-wasm` | `xsltjs`            |
| -------------------------------- | ------------------- | -------------- | ------------------- |
| Plain templates, 1k / 0.1 MB     | 32 ms               | 28 ms          | 196 ms              |
| Plain templates, 20k / 1.4 MB    | 214 ms              | 123 ms         | **> 30 s (killed)** |
| Plain templates, 100k / 7.2 MB   | 879 ms              | 511 ms         | > 30 s              |
| Key grouping, 1k                 | 30 ms               | 29 ms          | 1011 ms             |
| Key grouping, 5k / 0.4 MB        | 82 ms               | 59 ms          | > 30 s              |
| Key grouping, 20k / 1.4 MB       | 465 ms              | 269 ms         | > 30 s              |

`xsltjs` degrades super-linearly (Node: 200 / 800 / 3200 records of the key stylesheet took 45 ms / 551 ms / 43 s), so it is unusable beyond roughly a thousand records, which is below the document sizes this project targets (`ADR-0017`).

### Size (gzip, as bundled by Vite; engine code runs lazily inside the Worker)

|                                        | WASM   | glue + wrapper | total       |
| -------------------------------------- | ------ | -------------- | ----------- |
| `@pretextbook` fork                    | 488 KB | ~31 KB         | **~520 KB** |
| `libxslt-wasm`                         | 396 KB | ~31 KB         | ~427 KB     |
| `xsltjs` (+ `@xmldom/xmldom`, `xpath`) | none   | 73 KB          | 73 KB       |

The two WASM candidates exceed the 100 KB gzip threshold of `AGENTS.md` §11 (as `libxml2-wasm` did, 418 KB, accepted in `ADR-0018`). `xsltjs` is under it.

### Browser requirements

- Both libxslt builds use **JSPI** (`WebAssembly.Suspending` / `promising`) to let C code `await` `fetch`. Per caniuse (not verified here): Chrome and Edge 137, Firefox 153, Safari 27. Chromium 158 here: works. Without JSPI the module aborts at load ("JSPI not supported by current environment"). Node 22 cannot run them either (Node-side tests would need a newer Node or the browser).
- **No cross-origin isolation needed** in Chromium: both ran in a Worker without COOP/COEP (`SharedArrayBuffer` was `undefined` there). The original `libxslt-wasm` still creates shared memory and pthread workers in its glue, which is a risk in Firefox/WebKit that was **not** tested; the fork's glue has no `shared: true` memory.
- `xsltjs` needs nothing special but pulls a CommonJS `fs` import (stubbed by the bundler; its default loader is replaced).

### Integration with the ResourceBundle (the part that needs adapter code)

1. **`fetch` is the engines' loader.** `xsl:include`, `xsl:import` and `document()` go through global `fetch` with the URL libxml2 builds (`project:/lib/common.xsl`, `project:/data.xml`). The adapter must replace `globalThis.fetch` inside the XSLT Worker **before** the module loads, serve only bytes from the bundle snapshot (`toEngineFileMap`, `ADR-0018`), and answer 404 for everything else. All 20 cases, including include/import/`document()` from the bundle, pass with that guard. The CSP (`default-src 'self'`) is a second layer, not the boundary.
2. **`document()` is synchronous and its argument is dynamic**, so the bundle must contain the target before the run. `ReferenceExtractor` already extracts `xsl:include` / `xsl:import` (`xsl-include`, `xsl-import`); it does **not** extract `document('literal')`. Follow-up: extract string-literal `document()` arguments from `select` / `test` / `match` attributes; computed arguments stay unsupported and show the engine's "failed to load external entity" as a localized diagnostic, plus `bundle.unresolved`.
3. **Diagnostics are text on stderr**, with no structured data: `xsl:message` text, parse errors (`project:/main.xsl:1: parser error : …`), compile errors (`compilation error: file … line 3 element nonsense`), runtime errors. libxslt keeps going after some compile errors (an unknown `xsl:` instruction still produced output), so the adapter captures console output per run, treats any `error` line as failure, and parses `file … line N` where present. Columns and XPath are not available. The glue binds `console` at load time, so the capture hook must also be installed before the module loads.
4. **Encoding:** documents and stylesheets are passed as bytes (UTF-8 case verified with CJK); other declared encodings are handled by libxml2. `xsltjs` would require decoding to text first, which conflicts with `ADR-0008` / `ADR-0010`.
5. **Hangs:** a synchronous engine call cannot be cancelled; the existing Worker pattern (terminate on cancel / 30 s timeout) applies. The original package hung on runaway recursion, the fork errors out.
6. **Output safety:** results are strings; HTML output goes to a sandboxed iframe as already required.

### Provenance and maintenance (unverified items marked)

- `libxslt-wasm` 0.0.20: single maintainer; its own README says it is niche and points users to other libraries for general use. `@pretextbook/libxslt-wasm` 0.1.1: a fork by the PreTeXt tooling community with a single maintainer, 0.x, its libxslt/libxml2 versions are **unverified**; it passes more cases (EXSLT works, no hang) but is the larger download (WASM 1.36 MB raw).
- Both wrapper `LICENSE` files are MIT; libxml2 and libxslt are MIT-licensed per the package READMEs. The npm tarballs do **not** ship the libxml2/libxslt copyright texts, so `THIRD_PARTY_NOTICES.md` generation would need an explicit entry (`notices:generate` handles this for `libxml2-wasm` today; same treatment needed). **Unverified** against the upstream repositories.

## Decision (recommendation)

1. **Adopt `@pretextbook/libxslt-wasm` (exact pin) as the default XSLT 1.0 engine behind a small `XsltEngine` adapter in `packages/workers`**, loaded lazily in a dedicated Worker (like `xsdWorker`), with the adapter rules above (bundle-only `fetch`, console capture before load, EXSLT modules registered, per-run Worker with timeout). Reasons: 20 of 20 cases, EXSLT, bounded recursion, 6 to more than 60 times faster than the pure-JS option already at 1k records (and the pure-JS option does not finish at 20k), and linear scaling to 7 MB.
2. **Keep `libxslt-wasm` 0.0.20 as the documented fallback.** The adapter is identical for both (the spike's `makeLibxsltEngine`); the spike is the regression test. Revisit if either stalls.
3. **Do not ship `xsltjs`** as default or as a no-JSPI fallback for now: it is fast to adopt (73 KB) but unusable beyond about 1k records, has no EXSLT, and no entity support; maintaining two engines with different behavior is not worth it for browsers that lack JSPI. Revisit only if usage data (there is none: no telemetry) or maintainer decision calls for broader browser support.
4. **XSLT 2.0/3.0 stays with the SaxonJS plugin (S1)**; nothing here changes `ADR-0002`.

## Decisions needed from the maintainer

1. Approve adding `@pretextbook/libxslt-wasm` (about 520 KB gzip, lazy-loaded in a Worker, MIT per package; `AGENTS.md` §11 size rule). Recommended: yes.
2. Accept the **browser floor for XSLT 1.0: engines with JSPI** (Chrome/Edge 137+, Firefox 153+, Safari 27+ per caniuse, unverified here). Other browsers show a localized "not supported in this browser" message in the XSLT feature only; the rest of the app is unaffected. Recommended: yes.
3. Confirm no CSP change is needed (none: `'wasm-unsafe-eval'` already present, no new origins).

## Consequences

- M4 gets a concrete plan: `XsltEngine` adapter + Worker + client (mirroring `xsdEngine` / `xsdClient`), `document()` literal extraction in `@xmlens/project`, stderr-to-`Diagnostic` mapping with localized wrappers (`AGENTS.md` §4.3.4), and a sandboxed-iframe output preview.
- Spike code stays under `spikes/xslt-s2/` as the regression harness; nothing is added to root `package.json`.
- Risks: single-maintainer 0.x dependency (pin exactly, bump deliberately); JSPI floor; no structured diagnostics; Firefox/WebKit behavior of both packages unmeasured (add to the CI e2e matrix when the feature is wired, as for `ADR-0018`).

## Alternatives considered

- **Pure-JS `xsltjs`:** rejected (performance, no EXSLT, entity handling, text-only inputs).
- **Browser-native `XSLTProcessor`:** removal in progress; also not available in Workers.
- **`xslt-polyfill` / `polyxslt` / `xslt-bridge`:** DOM-bound main-thread polyfills, not Worker-friendly, internals or feature coverage unsuitable.
- **Compiling libxslt ourselves:** would give structured error callbacks and smaller output, but adds a native toolchain and maintenance burden; revisit only if the fork stalls.
- **SaxonJS for XSLT 1.0 too:** violates the default-build rule of `ADR-0002`.

## Implementation notes (DEV-0066)

- `packages/workers/src/xslt{Protocol,Engine,Worker,Client,Diagnostics}.ts` mirror the XSD/DTD workers. The engine installs the bundle-only `fetch` and the console capture **before** the dynamic import, answers `unsupported` without importing the module when `WebAssembly.Suspending` is missing, and deletes every WASM object in `finally`.
- Observed libxslt stderr shapes (Chromium 158, package 0.1.1): `FILE:LINE: parser error : MSG` plus two context lines; `compilation error: file F line N element E` plus detail lines; `XPath error : MSG` before `runtime error: file F line N element E`; `xsl:message` text as bare lines. `parseXsltStderr` covers exactly these (fixtures in `xsltDiagnostics.test.ts`); any error line makes the run a failure because libxslt otherwise continues after compile errors.
- Parameters are passed as XPath string literals (`xpathStringLiteral`), because the package evaluates parameter values as XPath expressions.
- `ReferenceExtractor` gained `xsl-document` (string-literal first argument of `document()` in `select`, `test`, `match`, `use`, `value`, `group-by` of XSLT elements); `toEngineFileMap` already aliases the literal resolved against the including document.
- The engine cannot run in Node 22 (no JSPI), so unit tests use a fake library and the real engine is covered by Playwright (`tests/e2e/xslt.spec.ts`, Chromium; the transform flows skip where JSPI is missing and assert the unsupported notice instead).
