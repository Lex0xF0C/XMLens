# ADR-0018: Spike S4 — WASM XSD 1.0 Validation Against a Prebuilt ResourceBundle

- **Status:** Accepted and implemented (2026-12-05): the maintainer approved the `libxml2-wasm` size exception (418 KB gzip, lazy-loaded) and adding `'wasm-unsafe-eval'` to the CSP; both are implemented in `DEV-0049` (see "Implementation notes")
- **Date:** 2026-12-05
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §3 / §5.6 / §8 (Spike S4) / §10 Open decision #3, `ADR-0001`, `ADR-0009`, `ADR-0016`, `AGENTS.md` §4.1.3, §4.2, §5

## Context

`ADR-0009` fixes a two-phase model: `packages/project` builds an immutable `ResourceBundle` asynchronously, and engines read only from it synchronously. Plan Open decision #3 asks which libxml2 WASM package should provide XSD 1.0 (and later DTD) validation. Spike S4 therefore compares the two candidates on the thing that matters for `ADR-0009`: validating a multi-file XSD set whose bytes come only from a `ResourceBundle` built by `buildResourceBundle` (`DEV-0045`), with an OASIS catalog mapping and no I/O in the engine.

Candidates (exact versions measured, both `MIT` per their `package.json`; the bundled libxml2 is MIT-licensed and ships `LICENSE.libxml2` / `COPYING`):

|                    | `xmllint-wasm` 5.3.0                                                                                                                     | `libxml2-wasm` 0.7.2                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Shape              | The `xmllint` CLI compiled with Emscripten; every `validateXML()` call spawns a new `Worker`, instantiates the module, and runs `main()` | Library bindings (`XmlDocument`, `XsdValidator`, `XmlInputProvider`); WASM embedded in one ES module |
| libxml2 version    | 2.13.8 (README)                                                                                                                          | unverified (exposes `XML_PARSE_NO_XXE` / `XML_PARSE_BIG_LINES`, so a recent 2.1x)                    |
| Last release (npm) | 5.3.0 on 2026-08-05; `6.0.0-rc.*` published 2026-11 (not measured)                                                                       | 0.7.2 on 2026-09-07; still `0.x` and the input-provider API is tagged `@alpha`                       |
| Maintainer         | single maintainer (fork of a long-lived project)                                                                                         | single maintainer                                                                                    |

## Method

Everything lives in `spikes/wasm-xsd/` (isolated `package.json` and lockfile; **not** a workspace member and **not** added to the root dependency graph, so `license:check`, notices, and the lockfile are unaffected).

- `harness.ts`: generates synthetic fixtures (no external origin), builds a real `ResourceBundle` with `buildResourceBundle` from a `MemoryFs`, and feeds both engines only from that bundle (`libxml2-wasm` through a synchronous `XmlBufferInputProvider`, `xmllint-wasm` through its preloaded in-memory file system). The baseline project exercises `xs:include` through a dot-segment path (`../../shared/ids.xsd`), `xs:import` through a catalog-mapped `http(s)` `schemaLocation` (`<uri>` entry to a project file), and `xs:import` of a percent-encoded CJK file name.
- `run.mjs`: one Node child process per candidate (so RSS is not mixed). `run-browser.mjs`: Chromium, module Worker plus WASM under the app's exact CSP, with and without `'wasm-unsafe-eval'`.
- Raw results are committed: `spikes/wasm-xsd/results/node-linux-x64.json`, `spikes/wasm-xsd/results/browser-chromium.json`.

Reproduce: `npm ci --prefix spikes/wasm-xsd && node spikes/wasm-xsd/run.mjs` (and `XMLENS_CHROMIUM=<path> node spikes/wasm-xsd/run-browser.mjs` when Playwright's own browser download is absent).

## Results

Environment: Linux x64, Node 22.23.5, Chromium 158. Single machine, 15 repetitions per timing (median); treat as order-of-magnitude, not as budgets. Both engines returned identical validity for every fixture (valid instance, instance with three schema errors, multi-error diagnostics).

### Performance (Node, medians)

| Scenario                                           | `libxml2-wasm`                         | `xmllint-wasm`                                 |
| -------------------------------------------------- | -------------------------------------- | ---------------------------------------------- |
| Module import (once)                               | 22 ms                                  | 1 ms (the WASM is loaded per call instead)     |
| First prepare + validate (5-file bundle)           | 8 ms                                   | 39 ms                                          |
| Validate a small instance, schema already prepared | 0.04 ms (schema compiled once, reused) | 35 ms (full re-instantiate per call; no reuse) |
| Compile + validate, 5 / 30 / 105 schema files      | 0.4 / 1.2 / 2.5 ms                     | 35 / 39 / 43 ms                                |
| Instance 1.2 MB / 6.3 MB / 12.8 MB                 | 36 / 158 / 322 ms                      | 93 / 287 / 521 ms                              |
| RSS after the 12.8 MB instance                     | about 273 MiB                          | about 248 MiB                                  |

`buildResourceBundle` itself took 1.5 ms (5 files), 5 ms (30), and 11 ms (105), so bundle building is not a bottleneck.

### Browser and CSP (Chromium)

- **Both candidates fail to start under the current CSP** (`script-src 'self'`): `WebAssembly.instantiate()` is blocked as `unsafe-eval`. Both work once `script-src` gains `'wasm-unsafe-eval'` (verified: valid instance valid, bad instance reports three errors). `wasm-unsafe-eval` permits only WebAssembly compilation, not JS `eval` / `new Function`, but it is still a CSP change and needs this ADR plus maintainer approval (`AGENTS.md` §4.2.2, §11). `packages/app/index.html` is **not** changed by this spike.
- Both made no network request other than loading their own bundled assets (`xmllint-wasm` loads its `.wasm` as a separate same-origin asset; `libxml2-wasm` embeds it).
- Firefox and WebKit were **not** run (only Chromium is available in this environment). `xmllint-wasm` requires module Workers, whose support in Firefox and WebKit is `unverified` here. Re-check in the CI e2e matrix when wiring the validator.

### Size

|              | `libxml2-wasm`                                                             | `xmllint-wasm`                                                       |
| ------------ | -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Shipped code | `lib/libxml2raw.mjs` 963 KB raw / 418 KB gzip (WASM embedded) plus wrapper | `xmllint.wasm` 779 KB raw / 273 KB gzip plus 26 KB / 11 KB gzip glue |

Both exceed the `100 KB` gzip threshold in `AGENTS.md` §11, so adding either as a dependency needs maintainer approval. Both would be loaded lazily inside a Worker, never in the main chunk.

### Integration with the ResourceBundle

1. **Engine-requested names are the literal reference resolved against the including document's URL, not the catalog target.** libxml2 builds the child URL itself (`project:/schemas/main.xsd` + `parts/base.xsd`), so a catalog-mapped `http(s)` location is requested under its original string. The adapter therefore needs an _engine URI to bytes_ map built from `bundle.edges` (`engineUriMap` in `harness.ts`: entries plus `resolveReference(edge.from, ref)` aliased to `edge.to`). Both engines work with this map (`libxml2-wasm` via the provider, `xmllint-wasm` by naming preloaded files after those URIs). Passing `project:/…` URIs as the document URL gives correct relative and `..` resolution in `libxml2-wasm`; `xmllint-wasm` needs those URIs mapped to MEMFS paths and fails on `..` through a directory that is not preloaded.
2. **Catalog entry type matters.** A `schemaLocation` is a URI reference, so the catalog must contain a `<uri>` entry; a `<system>` entry did not apply in the resolver (the `http(s)` reference stayed `external-network`, correctly never fetched). Profile Pack catalogs for XSD locations should use `uri`/`rewriteURI`.
3. **The engines hide unresolved imports.** A missing `xs:import` target compiles without error in both engines (the import is skipped; later type errors may mention the missing namespace). `ResourceBundle.unresolved` is the only reliable signal and must be surfaced next to validation results. A missing `xs:include` is an engine error.
4. **Raw non-ASCII `schemaLocation` is not usable by libxml2** (both packages): an `xs:import` is silently skipped without even asking the loader, and an `xs:include` fails with "could not build an URI from the schemaLocation". The percent-encoded form works and reaches the loader as decoded UTF-8. `buildResourceBundle` resolves the raw form successfully, so the bundle and the engine disagree. Planned follow-up: a `warning` diagnostic from the bundle builder or extractor when a schema reference contains non-ASCII characters (relevant for Japanese file names).
5. **Include cycles** (`main.xsd` includes `b.xsd` includes `main.xsd`) are handled by both engines and by the bundle builder.

### Security and diagnostics

- External entities: `libxml2-wasm` provider is the only way to read anything, and with `ParseOption.XML_PARSE_NO_XXE` external entities and DTDs are never loaded (hard-off, `AGENTS.md` §4.2.12). `xmllint-wasm` cannot load them either (`failed to load external entity` warning; there is no network or host file system in the browser). No file content leaked in either engine in the Node probes (`file:///etc/passwd`, `http://127.0.0.1:9/`).
- Entity amplification (billion laughs) is stopped by libxml2's built-in limit in both (`Maximum entity amplification factor exceeded`), in under 1 ms (`libxml2-wasm`) or about one call latency (`xmllint-wasm`).
- **`libxml2-wasm` requires `XML_PARSE_NOENT | XML_PARSE_NO_XXE` when parsing instances.** Without `NOENT`, any document that contains an entity reference (even an internal one) makes `validate()` throw a detail-less `XmlError("Invalid input or internal error")`. With both flags, internal entities validate and external ones expand to nothing.
- **Diagnostic quality:** `libxml2-wasm` returns structured details (`message`, `level`, `line`, `col`, `file`, `xpath`); `col` is mostly `0`, `xpath` is filled. `xmllint-wasm` returns only text lines; the wrapper splits stderr by line, so context-echo lines appear as bogus extra "errors" (visible in the malformed and XXE probes), and no column or XPath is available. XMLens' `Diagnostic` model (`{severity, code, messageKey, range, xpath?}`) maps directly from the former and needs fragile parsing for the latter. Engine messages are English-only (`AGENTS.md` §4.3.4) in both.

## Decision (recommendation)

1. **Adopt `libxml2-wasm` (pinned exactly) as the XSD 1.0 engine behind a small `XsdEngine` adapter in `packages/workers`**, loaded lazily inside the validation Worker. Reasons: a synchronous input provider is exactly the `ADR-0009` sync phase; the compiled schema is reusable (about 0.04 ms versus about 35 ms per validation, which makes validate-as-you-type feasible); structured diagnostics with line, level, and XPath; 1.6 to 2.6 times faster on 1 to 13 MB instances; a single module with the WASM embedded.
2. **Keep `xmllint-wasm` as the documented fallback.** The adapter interface and `engineUriMap` keep a swap cheap, and the spike harness is the regression test for either engine. Revisit if `libxml2-wasm` stalls or its alpha input-provider API breaks (it is `0.x`; pin the exact version and bump deliberately).
3. **Adapter rules:** instances and schemas are parsed with `XML_PARSE_NOENT | XML_PARSE_NO_XXE`; the input provider is process-global, so register it per validation session inside a Worker and call `xmlCleanupInputProvider()` on teardown; every `XmlDocument`, `XsdValidator` must be `dispose()`d; map detail-less `XmlError` to a `VALIDATION_ENGINE_ERROR` diagnostic; always show `bundle.unresolved` with the result; apply the Worker timeout and cancellation from `AGENTS.md` §4.2.6 (a synchronous call cannot be interrupted, so cancellation means terminating the Worker).
4. **CSP:** accept adding `'wasm-unsafe-eval'` to `script-src` in `packages/app/index.html` (and the dev-server CSP of `ADR-0007`) when validation is wired. Nothing else is loosened. **Maintainer approved on 2026-12-05; implemented with the validator wiring in `DEV-0049`.**
5. **Dependency approval:** adding `libxml2-wasm` (418 KB gzip, MIT, pre-1.0, single maintainer) needed the `AGENTS.md` §11 approval, **granted by the maintainer on 2026-12-05 on the condition that it is lazy-loaded**; `license:check` / `notices:generate` must pick it up when it enters the root graph. **Added to `packages/workers` in `DEV-0049`.**

## Consequences

- Plan Open decision #3 can be closed once the maintainer approves points 4 and 5.
- Planned follow-ups in `packages/project` (not done here): a public `toEngineFileMap(bundle)` helper replacing the harness-local `engineUriMap`; a non-ASCII `schemaLocation` warning; a docs note that XSD location catalogs use `uri` entries.
- DTD validation (P1) and RelaxNG (P2) are not measured. `libxml2-wasm` marks RelaxNG as deprecated because libxml2 plans to remove it; DTD validation exists in its API (`DtdValidator`).
- XSD 1.1 assertions remain unsupported by either engine (libxml2 is XSD 1.0 only); the UI must state this (`AGENTS.md` §8).

## Unverified / limits of this spike

- Browser timings were not collected (the browser run is a functional check). Firefox, WebKit, mobile Safari memory limits, and WASM memory ceilings in the browser are `unverified`.
- The libxml2 version inside `libxml2-wasm` 0.7.2 is `unverified`; `xmllint-wasm` 6.0.0-rc was not tested.
- Fixtures are small synthetic schemas; real Akoma Ntoso / LegalRuleML / CVRF / XLIFF schema sets (hundreds of files, `xs:redefine`, large enumerations) are not yet measured and may change compile times.
- Single machine, Node 22.23.5, Chromium 158; numbers are indicative only.

## Alternatives considered

- **Keep `xmllint-wasm` as primary:** simplest stable surface, but no compiled-schema reuse (a Worker and module instantiation per call), text-only diagnostics, and no synchronous resolver hook, which fights `ADR-0009`.
- **Bundle-time rewriting of `schemaLocation`** to make engines happy (non-ASCII, catalog targets): rejected, it would validate a modified schema.
- **Browser-native or JS-only XSD validators:** none credible for XSD 1.0 completeness; not evaluated beyond the plan's §3 decision.

## Implementation notes (`DEV-0049`)

- **Dependency and CSP:** `libxml2-wasm@0.7.2` (exact) is a dependency of `@xmlens/workers`; `license:check` and `notices:generate` pick it up (the generator now also reproduces `LICENSE.libxml2`, the bundled libxml2 license). `script-src` gained only `'wasm-unsafe-eval'` in `packages/app/index.html`, `vite.config.ts` (production and `vite serve` CSP), and the CSP tests (which now reject the exact token `'unsafe-eval'`, not the substring). `ADR-0007`'s CSP strings were updated accordingly. Vite builds workers as ES modules (`worker.format: 'es'`) so the XSD worker can load the engine through a dynamic import; the engine chunk (~1.1 MB raw, WASM embedded) is fetched only when the first validation runs.
- **Layering:** `@xmlens/project` gained `toEngineFileMap(bundle)` and `findNonAsciiSchemaReferences(bundle)` (the follow-ups listed above). `@xmlens/workers` has `xsdEngine.ts` (adapter, Node-tested), `xsdWorker.ts` (versioned RPC, own `XSD_PROTOCOL_VERSION`), and `xsdClient.ts` (one short-lived Worker per run; timeout and cancel both terminate it, default 30 s). `xsdEngine.ts` is deliberately not re-exported from the package barrel so the WASM stays out of every other chunk.
- **Adapter rules applied:** `XML_PARSE_NOENT | XML_PARSE_NO_XXE` on schema and instance; the instance is always parsed as UTF-8 (the editor text is handed over as UTF-8 bytes whatever the XML declaration says); the input provider is registered only for the call and cleaned up in `finally`; `XmlDocument` and `XsdValidator` are `dispose()`d; detail-less errors become `VALIDATION_ENGINE_ERROR`; `bundle.unresolved` always becomes `XSD_UNRESOLVED_REFERENCE` warnings next to the result.
- **UI:** a toolbar button opens an XSD dialog (`packages/app/src/app/xsdDialogDom.ts`, `bindXsdDialog.ts`, `xsdValidation.ts`). The user picks files or a folder (files stay in memory for the session), a root schema, and optionally `catalog*.xml` files that are parsed as OASIS catalogs. Results are stored per tab, shown in the diagnostics list and as editor markers with a summary appended to the result box, and cleared when the tab's text changes. Ranges of catalog/schema diagnostics are dropped because they point into other files. Selecting schemas from an XML Project, `xsi:schemaLocation` discovery, and validate-as-you-type are follow-ups.
- **Locale keys:** `diagnostics.xsd.*`, `diagnostics.bundle.*`, `diagnostics.resolver.*`, `diagnostics.catalog.*`, and `diagnostics.reference.*` are registered in `en.json` and `ja.json`; `diagnostics.manifest.*` stays unregistered until a UI shows manifest diagnostics.
- **Still unverified:** Firefox and WebKit behavior of the module Worker with embedded WASM (covered only where the CI e2e matrix runs `tests/e2e/xsd.spec.ts`); real Akoma Ntoso/LegalRuleML/CVRF/XLIFF schema sets.
