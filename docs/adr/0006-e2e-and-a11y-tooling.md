# ADR-0006: Cross-Browser E2E & Accessibility Tooling (Playwright + axe)

- **Status:** Accepted (2026-11-28 — `e2e-spike` passed 6/6 across Chromium, Firefox, and WebKit on CI run `46068522284`; constraints retained: `devDependencies` only, unmodified, never bundled into `dist/` or GitHub Pages; `MPL-2.0` exceptions strictly `@axe-core/playwright` and `axe-core`; Playwright browser binaries excluded from git and `dist/`; production `tests/e2e/` passes `16/16` in Chromium and WebKit and Tests 3–8 in Firefox, while the 2 Firefox × `axe` tests are temporarily skipped under explicit maintainer approval as of 2026-11-30 due to deterministic `SIGSEGV`, root cause `unverified`)
- **Date:** 2026-11-24 (updated 2026-11-27; promoted 2026-11-28; production `tests/e2e/` added 2026-11-28; Firefox diagnostics updated 2026-11-29; maintainer-approved Firefox skip recorded 2026-11-30)

## Context

`AGENTS.md` §4.4, §6, and `IMPLEMENTATION_PLAN.md` §7 require cross-browser E2E testing (Chromium, Firefox, WebKit) and automated WCAG 2.2 AA accessibility checks (axe). In addition, `ADR-0005` gates the CodeMirror 6 Shadow DOM + `adoptedStyleSheets` spike on live browser verification of `securitypolicyviolation` events, styling, keyboard operability, and CJK IME behavior across Chromium, Firefox, and WebKit.

Before installing any test dependencies, we verified package licenses (`AGENTS.md` §4.1.3), maintenance status, sizes, AI Studio sandbox feasibility, and CI execution design.

## Package Metadata & License Assessment

Initial registry metadata was queried via `npm view` on 2026-11-24; installed versions and `package-lock.json` metadata below were verified on 2026-11-27 after maintainer conditional approval. Browser execution in this AI Studio environment remains **unverified** (no browser binaries installed).

| Package                | Installed Version | License       | Unpacked Size (npm) | Last npm Publish | Direct Dependencies      | Scope (`package-lock.json`) |
| ---------------------- | ----------------- | ------------- | ------------------- | ---------------- | ------------------------ | --------------------------- |
| `@playwright/test`     | `1.65.1`          | `Apache-2.0`  | `28,542` B          | `2026-11-13`     | `playwright@1.65.1`      | `dev: true`                 |
| `playwright`           | `1.65.1`          | `Apache-2.0`  | `5,064,151` B       | `2026-11-13`     | `playwright-core@1.65.1` | `dev: true`                 |
| `playwright-core`      | `1.65.1`          | `Apache-2.0`  | `13,971,424` B      | `2026-11-13`     | `{}`                     | `dev: true`                 |
| `@axe-core/playwright` | `4.14.1`          | **`MPL-2.0`** | `48,901` B          | `2026-11-24`     | `axe-core@~4.14.1`       | `dev: true`                 |
| `axe-core`             | `4.14.1`          | **`MPL-2.0`** | `3,437,349` B       | `2026-11-16`     | `{}`                     | `dev: true`                 |

_(Note: the initial 2026-11-24 proposal listed `@axe-core/playwright@4.14.0`; on installation on 2026-11-27 npm resolved `@axe-core/playwright@4.14.1` published `2026-11-24`, which matches `axe-core@4.14.1`.)_

### License Policy Impact (`AGENTS.md` §4.1.3 & `scripts/check-licenses.mjs`)

1. **`@playwright/test`, `playwright`, `playwright-core`:** `Apache-2.0` — in the repository allowlist (`ALLOWED_LICENSES`), actively maintained (`2026-11-13`), zero transitive dependencies beyond `playwright`/`playwright-core`. Browser binaries themselves (~hundreds of MB) are downloaded separately by `playwright install` outside npm, are never committed to the repository, and are never included in `dist/`.
2. **`@axe-core/playwright` and `axe-core`:** Both are licensed under **`MPL-2.0`**.
   - Per `AGENTS.md` §4.1.3, `MPL-2.0` requires explicit maintainer approval.
   - `scripts/license-exceptions.json` now contains reviewed exceptions strictly scoped to `@axe-core/playwright` (`~4.14.1`, `MPL-2.0`) and `axe-core` (`~4.14.1`, `MPL-2.0`) with `reviewed-by: "maintainer"`.
   - Both packages are **`devDependencies` only** (`dev: true` in `package-lock.json`), used **unmodified** inside the Playwright test runner, and **never bundled into `dist/`** or shipped to GitHub Pages.
   - Verified via `npm run notices:check`: `THIRD_PARTY_NOTICES.md` and `packages/app/public/THIRD_PARTY_NOTICES.md` continue to list only the 2 bundled runtime packages (`saxes@6.0.0` and `xmlchars@2.2.0`), confirming test dependencies are excluded from runtime third-party notices.

## Decision & Implemented Scope (2026-11-27)

Maintainer granted conditional acceptance of Playwright + axe under the constraints below:

1. Installed `@playwright/test@1.65.1`, `@axe-core/playwright@4.14.1`, and `axe-core@4.14.1` strictly in root `devDependencies` (zero changes to runtime `dependencies` or `packages/*/package.json`).
2. Restricted `scripts/license-exceptions.json` additions solely to `@axe-core/playwright` and `axe-core` (`~4.14.1`, `MPL-2.0`, `reviewed-by: "maintainer"`).
3. Added `playwright-report/`, `test-results/`, and `.spike-dist/` to `.gitignore` (and `eslint.config.mjs` `ignores`). Playwright browser binaries are never committed to git and never copied into `dist/`.
4. Prepared the isolated CodeMirror 6 spike E2E + axe spec (`spikes/codemirror/playwright.config.ts` and `spikes/codemirror/e2e.spec.ts`) targeting the static `vite preview` server (`http://127.0.0.1:3100/`) and added `npm run test:e2e:spike` to `package.json`.
5. Added the isolated `e2e-spike` job to `.github/workflows/ci.yml` without modifying `check`, `audit`, `permissions` (`contents: read`), or `.github/workflows/pages.yml`. Full-app `npm run test:e2e` remains deferred until M1b.

## AI Studio Environment Check (Read-Only Probe)

Probed the current AI Studio Linux container without installing Playwright browser binaries:

- **Kernel / runtime:** `Linux localhost 4.19.0-gvisor #1 SMP x86_64 GNU/Linux` (gVisor sandbox), running as `uid=0(root)` with ~`504 GB` available disk and `apt-get` / `dpkg` available.
- **Pre-installed browsers:** None (`chromium`, `chromium-browser`, `google-chrome`, `firefox`, `webkit`, and system browser executables are absent).
- **System shared libraries:** `libnss3.so`, `libgbm.so.1`, `libasound.so.2`, and `libwayland-server.so.0` are present; GTK3/WebKitGTK/Firefox runtime dependencies are **not** verified present.
- **Feasibility assessment:** Running Playwright browsers (`playwright install`) in this AI Studio environment remains **unverified** (binaries would not persist across workspace resets, must never be committed to git or `dist/`, and gVisor commonly blocks Chromium user namespaces without `--no-sandbox`). Therefore, automated Playwright execution is **unverified** in AI Studio and runs in GitHub Actions `e2e-spike`.

## CI Job Design (`e2e-spike` Added to `.github/workflows/ci.yml`)

The `e2e-spike` job runs in `.github/workflows/ci.yml` as a separate job alongside `check` and `audit` (keeping `npm run check` fast without browser downloads, and keeping `permissions: contents: read` unchanged):

```yaml
e2e-spike:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
    - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7
      with:
        node-version: '22'
        cache: 'npm'
    - run: npm ci
    - run: npx playwright install --with-deps chromium firefox webkit
    - run: npm run test:e2e:spike
```

Review notes & remaining TODOs:

- **Initial CI failure & `webServer.cwd` requirement (2026-11-27):** The first `e2e-spike` CI run failed during Playwright `webServer` startup with `[WebServer] ✘ [ERROR] Could not resolve ".../spikes/codemirror/spikes/codemirror/vite.config.ts"` (`Exit code: 1`). Per Playwright's `TestConfigWebServer.cwd` documentation and runtime loader (`playwright@1.65.1`, `path.resolve(configDir, cwd)`), `webServer.cwd` defaults to the directory containing `playwright.config.ts` (`spikes/codemirror/`), and relative `cwd` values are resolved from that directory. Because `spikes/codemirror/playwright.config.ts` invokes `--config spikes/codemirror/vite.config.ts` from the repository root, `webServer.cwd: '../..'` is required.
- **Second CI run & hidden file input `aria-hidden` fix (2026-11-27, run `45974182477`):** `webServer` startup succeeded and `3/6` tests passed across `chromium`, `firefox`, and `webkit` (the Format → Undo/Redo + `Tab` exit spec passed in all 3 browsers, and the first spec passed `CSP violations: 0`, `<style>` `0`, `adoptedStyleSheets > 0`, and `aria-label` checks). The sole failure across all 3 browsers was axe rule `label` (`critical`) on `spikes/codemirror/main.ts`'s visually hidden `<input class="hidden-file-input" type="file" tabindex="-1">`, which lacked `aria-hidden="true"` (present on the matching input in `packages/app/src/main.ts`). Added `'aria-hidden': 'true'` while preserving `tabindex: '-1'` (so `axe-core` `aria-hidden-focus` `tabIndex >= 0` remains satisfied) without weakening `e2e.spec.ts` axe assertions.
- **Third CI run — green across all 3 browsers (2026-11-28, run `46068522284`):** `e2e-spike` passed all `6/6` tests (`2` specs × `chromium`, `firefox`, `webkit`) with `0` `securitypolicyviolation` events, `0` console/page errors, and `0` axe `wcag22aa` violations, satisfying the `e2e-spike` promotion criterion (`Status` promoted to `Accepted`). Main-app `npm run test:e2e` and CI `e2e` job remain deferred to M1b.
- **TODO (`actions/upload-artifact`):** Uploading `playwright-report/` on failure (`if: failure()`) is intentionally omitted until the exact 40-character commit SHA for `actions/upload-artifact` is verified (never guess SHAs).
- **Production static target (`vite preview`):** `test:e2e:spike` builds `spikes/codemirror/` and launches `vite preview` (`127.0.0.1:3100`) rather than `vite dev`, exercising strict `style-src 'self'`.
- **Telemetry / assertions:** `spikes/codemirror/e2e.spec.ts` attaches `page.addInitScript` for `securitypolicyviolation` events alongside `console` (`error`) and `pageerror` listeners, asserting zero errors across `chromium`, `firefox`, and `webkit`, plus `wcag22aa` axe checks.
- **Promotion criterion (satisfied for `e2e-spike`, 2026-11-28):** Run `46068522284` achieved green across Chromium, Firefox, and WebKit; main-app `npm run test:e2e` extends this harness in M1b Step 3.
- **M1b Step 3 production `e2e` harness (`tests/e2e/`, 2026-11-28):** Added `tests/e2e/playwright.config.ts` (`vite preview --host 127.0.0.1 --port 3000`, `cwd: '../..'`), `tests/e2e/helpers.ts`, `tests/e2e/app.spec.ts` (`8` scenarios × `2` locales `en`/`ja` across `chromium`, `firefox`, `webkit`), `npm run test:e2e`, and the CI `e2e` job in `.github/workflows/ci.yml` (using the same pinned `actions/checkout` and `actions/setup-node` commit SHAs, without `actions/upload-artifact`). Because AI Studio has no installed browsers, `npm run test:e2e` browser execution remains **`unverified`** locally and awaits the GitHub Actions `e2e` CI run; real IME composition, screen readers, and macOS/Safari hardware remain manual-only.
- **CI `e2e` runs (`46145858031`: `16/48`, post-`DEV-0017`: `28/48`, post-`DEV-0018`: `32 passed, 16 failed`, `workers: 1`, 2026-11-28) — Verified facts vs. `unverified` causes:**
  - **Verified:** (1) `xml({ autoCloseTags: false })` resolved the closing-tag duplication across Tests 3, 5, 6 and Test 8's diagnostic jump (`21`), (2) `xmlEditorTheme` `>= 24px` `.cm-search` sizing resolved the `wcag22aa` axe violations in Chromium and WebKit, (3) Test 8 passed after fixing the caret arithmetic mistake (`17` = `wellFormedXml.indexOf('</child>')`), (4) `DEV-0018` refuted the `GutterView`/`updateAttrs` `cssText` hypothesis (the 3 startup `cssText` records also appear in passing Tests 2, 5, 6, while Tests 3 & 8 hit `style-src-attr` with `0` `setAttribute('style')` calls and `sourceFile: ""`/`lineNumber: 0`; all failing Chromium CSP tests 1, 3, 7, 8 use `Control+A` + typing, unlike passing Tests 2, 5, 6), (5) Test 4 Undo in Chromium and WebKit has `readEditorLines = ["<root><a><b/></a></root>", ""]` with `data-doc-length = 25` (`EditorState.doc` itself holds trailing `\n`), and (6) CI `workers: 1` did not resolve Firefox `Page crashed` in Tests 1 & 2 (`en`/`ja`), while axe-free Tests 3–8 pass in Firefox.
  - **Resolved in `DEV-0020` CI run (`87 tests`, `workers: 1` → `71 passed / 12 skipped / 4 failed`, 2026-11-29):**
    - **Chromium (`23/23`: `app.spec.ts` `16/16` + `S1`–`S7` `7/7`) & WebKit (`23/23`: `app.spec.ts` `16/16` + `S1`–`S7` `7/7`):** Passed completely with zero CSP violations and zero trailing `\n` (`ADR-0005` records the verified CI effect vs. `unverified` internal mechanism).
    - **Firefox (`app.spec.ts` Tests 3–8 `en`/`ja` + `S1`–`S7` + `F1`–`F3` passed; 4 failures are exclusively Firefox `app.spec.ts` Tests 1 & 2 `en`/`ja`):**
      - Test 1 (`app.spec.ts:77`, `en`/`ja`): Crashed (`Page crashed`) waiting for `.diag-list .diag-item-btn` after 4 prior `AxeBuilder` calls (`initial-empty`, `sample-loaded`, `about-dialog`, `save-dialog`) and `Mod+a` + `<root><broken></root>` (before opening Search).
      - Test 2 (`app.spec.ts:106`, `en`/`ja`): Crashed inside `AxeBuilder.analyze()` (`frame.evaluate: Page crashed`) on `theme-light` after `<root><broken></root>` + Search panel open.
      - `diag-firefox-axe.spec.ts`: `F1` (empty, `passes=25`), `F2` (sample, `passes=25`), and `F3` (About dialog, `passes=14`) passed with `0` violations; `F4` (malformed + Search, all rules), `F5` (`color-contrast` disabled), and `F6[1/light]` all crashed inside `AxeBuilder.analyze()` (`frame.evaluate: Page crashed`), proving `color-contrast` alone is not the trigger. In contrast, axe-free Tests 5 & 8 (both using malformed XML and `.diag-list`, with Test 5 also opening Search) pass in Firefox.
  - **`DEV-0021` Firefox crash isolation & CI logging (`tests/e2e/diag-firefox-axe.spec.ts`, `.github/workflows/ci.yml`, 2026-11-29):**
    - Added non-failing independent-page scenarios `F7`–`F14` to `tests/e2e/diag-firefox-axe.spec.ts` (keeping `F1`–`F6` and leaving `app.spec.ts` Tests 1–2 unskipped): `F7` (malformed XML without Search, all rules), `F8` (malformed XML without Search, `.exclude('#cm-host')`), `F9` (malformed XML without Search, `.include('#cm-host')`), `F10` (malformed XML + Search, `.exclude('#cm-host')`), `F11` (well-formed sample + Search, all rules), `F12` (5 separate pages testing `wcag2a`/`wcag2aa`/`wcag21a`/`wcag21aa`/`wcag22aa` individually), `F13` (4 sequential `AxeBuilder` runs followed by `Mod+A` + well-formed edit length check without waiting for diagnostics), and `F14` (4 sequential `AxeBuilder` runs followed by `Mod+A` + `<root><broken></root>` + `.diag-list` wait reproducing Test 1). All diagnostics subscribe to `page.on('crash')` and `page.on('pageerror')` and emit single-line `[diag] <label> ...` logs.
    - **Temporary CI `DEBUG=pw:browser` tracing (`.github/workflows/ci.yml`):** Added `env: DEBUG: pw:browser` exclusively to the existing `e2e` job's `Run production app E2E and a11y checks` step (preserving all pinned action commit SHAs and job layout without splitting a separate job) to capture Firefox browser-process `stderr` on `Page crashed`. **Impact:** Substantially increases CI `e2e` job log volume across Chromium, Firefox, and WebKit; revert once the Firefox crash cause is identified.
    - **Verified in CI runs (`46221771732`, `46240956864`, `46241950996`, 2026-11-29):** Across all 3 runs, `check` and `e2e-spike` passed while only main-app `e2e` failed in Firefox (`en`/`ja`). Run `46241950996` (`DEBUG=pw:browser`) recorded the Firefox child process exiting with `signal 11` (`SIGSEGV`) before Playwright reported `Page crashed`. `diag-firefox-axe.spec.ts` confirmed: `F1` (empty), `F2` (sample), `F3` (About dialog), `F11` (well-formed sample + Search), `F12[wcag2aa]`, and `F12[wcag21aa]` passed; `F4` (malformed + Search), `F5` (`color-contrast` disabled), `F7` (malformed without Search — proving Search panel is not required), `F12[wcag2a]`, `F12[wcag21a]`, and `F12[wcag22aa]` crashed. (`F8`–`F10`, `F13`–`F14` outputs and exact engine-level cause remain **`unverified`** until reported/tested.)
  - **`DEV-0022` Firefox rule/DOM/axe-free isolation (`tests/e2e/diag-firefox-axe.spec.ts`, 2026-11-29):**
    - Without modifying production `packages/*` or disabling/skipping Firefox `app.spec.ts` axe assertions, added `F0` and `F15a`–`F18` to `tests/e2e/diag-firefox-axe.spec.ts`: `F0` (records `browser.version()`, `@playwright/test` `1.65.1`, `axe-core` `4.14.1`, and `userAgent`), `F15a` (5 cycles of malformed XML + `.diag-list` interaction + Search/theme toggling without `AxeBuilder`), `F15b` (Test 1's sample/About/Save/`Mod+A`/malformed/Search sequence without `AxeBuilder`), `F16` (single rules including `target-size` [sole `wcag22aa` rule], `label-content-name-mismatch` [sole `wcag21a` rule], `document-title`, `color-contrast`, `button-name`, `label`, `aria-hidden-focus`, `scrollable-region-focusable`, `link-in-text-block`, `nested-interactive`, plus 4 disjoint chunks covering all `62` `wcag2a` rules), `F17` (`target-size` and `label-content-name-mismatch` / all tags with `.exclude`/`.include` across `#cm-host` and `.diag-pane`), and `F18` (`AxeBuilder.setLegacyMode(true)` on malformed XML without Search).
    - **Verified in post-`DEV-0022` CI observations (2026-11-29):** `F18` (`setLegacyMode(true)`) passed even with all WCAG tags, while `target-size`, `label-content-name-mismatch`, and `nested-interactive` were identified as crashing rules under default `AxeBuilder` (`runPartialRecursive` + `blankPage` `finishRun`). Exact `runPartial` vs. `finishRun` failure stage, per-rule internal trigger, and cross-test post-crash impact remain **`unverified`**.
  - **`DEV-0023` rule-internal, `legacyMode`, and execution-order isolation (`tests/e2e/diag-firefox-axe.spec.ts`, 2026-11-29 — `unverified` pending CI run):**
    - Without modifying production `packages/*` or `tests/e2e/app.spec.ts`, added `F19`–`F21` to `tests/e2e/diag-firefox-axe.spec.ts`:
      - `F19`: Completes `#cm-host`/`.diag-pane` scope matrix for `nested-interactive` and `label-content-name-mismatch`, and tests each of `target-size`, `label-content-name-mismatch`, and `nested-interactive` across `legacy-targets` (`setLegacyMode(true)` node inspection), `runpartial-inpage` (`axe.runPartial` returning summary only, no `blankPage`), `runpartial-ipc` (`axe.runPartial` returning full `PartialResult` over IPC, no `finishRun`), `no-selectors` (`selectors: false, ancestry: false, xpath: false`), and `violations-only` (`resultTypes: ['violations']`).
      - `F20`: Step-by-step stage trace (`F20a`: `inject` → `getFrameContexts` → `runPartial-inpage` → `runPartial-ipc` → `blankPage-finishRun`), `F20b` (`mainFrame` `axe.configure` before `runPartial` + `finishRun`), `F20c`/`F20d` (all WCAG tags with `selectors`/`ancestry`/`xpath` disabled or `resultTypes: ['violations']`), `F20e` (`legacyMode=true` on malformed XML + Search across `light`/`dark`/`high-contrast`), and `F20f` (`legacyMode=true` across Test 1's 5-check sequence).
      - `F21`: Cross-test and same-page execution-order checks (`F21a` pre-crash healthy control → `F21b` deliberate `target-size` crash trigger inspecting `browser.isConnected()` and `contextPages` → `F21c` immediate post-crash normal `AxeBuilder` control → `F21d` post-crash axe-free malformed XML check → `F21e` same-page 4 normal `AxeBuilder` runs + `500 ms` wait + `Mod+A` malformed XML step-by-step probe → `F21f` same-page 4 `legacyMode=true` runs before malformed XML).
  - **`DEV-0024` DOM / Shadow DOM / Accessibility Tree state, crash threshold, and CodeMirror interaction isolation (`tests/e2e/diag-firefox-axe.spec.ts`, 2026-11-29 — `unverified` pending CI run):**
    - Without modifying production `packages/*` or `tests/e2e/app.spec.ts`, added `F22`–`F24` to `tests/e2e/diag-firefox-axe.spec.ts`:
      - `F22` (`F22a` baseline without axe, `F22b` 4 normal `AxeBuilder` calls, `F22c` 4 `setLegacyMode(true)` calls): Captures Light DOM state, `#cm-host` `ShadowRoot` state (`adoptedStyleSheets`, `[style]` counts, `.cm-content`, `.cm-lintRange`/`.cm-lint-marker`), `window.axe` / `[data-axe]` artifacts, and Playwright `ariaSnapshot()` hashes/trees (`page`, `body`, `#cm-host`, diagnostics `<section>`) before and after each `axe` run and across `Mod+A` → malformed XML → `.diag-list`, emitting incremental diffs.
      - `F23` (`F23a-threshold-k0..k4`, `F23b-single-axe-step1..4`, `F23c-4axe-all-initial-then-mod-a`): Isolates after which of the 4 `AxeBuilder` checkpoints (`k = 0..4` cumulative, single call at step `1..4` only, or 4 repeated calls on `initial-empty`) Test 1's `Mod+A` + `<root><broken></root>` + `.diag-list` flow crashes.
      - `F24` (`F24a`–`F24g`): Separates Firefox + `axe-core` behavior from CodeMirror DOM updates by testing 4 normal `AxeBuilder` calls with `.exclude('#cm-host')` before `Mod+A` malformed XML (`F24a`), 4 calls on `initial-empty` before direct typing without `Mod+A` (`F24b`), 4 Test 1 calls followed by settled well-formed `Mod+A` + worker XPath update (`F24c`), Search panel + theme/locale updates without malformed XML (`F24d`), Light DOM-only theme/locale/dialog updates without CodeMirror edits (`F24e`), heavy CodeMirror `Format` → `Undo` → `Redo` (`F24f`), and typing malformed `<broken>` into the sample without `Mod+A` (`F24g`).
  - **`DEV-0025` Three-stage Firefox isolation (`F25`–`F27`) following `DEV-0024` CI observations (`tests/e2e/diag-firefox-axe.spec.ts`, 2026-11-29 — new scenarios `unverified` pending CI run):**
    - **Reported `DEV-0024` CI narrowing:** Reaching 4 `axe` checks is not strictly required to trigger the crash, normal theme updates and well-formed CodeMirror edits succeed after `axe`, and malformed XML input plus diagnostic display updates remain the primary crash condition. Exact causal mechanism remains **`unverified`**.
    - **Added `F25`–`F27` in `tests/e2e/diag-firefox-axe.spec.ts` (zero production `packages/*` or `app.spec.ts` edits):**
      - **Stage 1 (`F25-stage1-{normal|legacy}-{initial|sample|about|save}`):** Records `MutationObserver` activity across `document` and wrapped `attachShadow` roots, `activeElement`, `[aria-hidden]`/`[inert]`/`dialog[open]`/`iframe`/`style`/`document.fonts.size`/`adoptedStyleSheets`/`window.axe` keys, and Playwright `ariaSnapshotJSON({ depth: 6 })` role summaries + diffs before vs. after individual normal vs. `legacyMode` `AxeBuilder.analyze()` calls across all 4 states.
      - **Stage 2 (`F26a`–`F26g`):** Isolates Worker diagnostic calculation vs. Light DOM and CodeMirror `ShadowRoot` updates after 4 normal `AxeBuilder` checks: full DOM baseline (`F26a`), Worker calculation complete with `.diag-list`, `.diag-message`, and `setDiagnostics` DOM updates suppressed (`F26b`), Worker result stripped to `wellFormed: false, diagnostics: []` keeping `.diag-message`/status bar active with empty `.diag-list` and `@codemirror/lint` (`F26c`), `.diag-list` DOM insertion alone blocked (`F26d`), `.diag-list` + `.diag-message` (`aria-live="polite"`) updates blocked (`F26e`), `.cm-lintRange`/`.cm-lintPoint`/`.cm-lint-marker` classes stripped in CodeMirror while keeping `.diag-list` (`F26f`), and direct `.diag-list` + `.diag-message` DOM injection without CodeMirror editing (`F26g`).
      - **Stage 3 (`F27a`–`F27g`):** Separates post-`axe` residual page/browser state from Firefox + `axe`/Playwright mechanisms: `delete window.axe` + settle (`F27a`), fresh second `Page` in the same `BrowserContext` (`F27b`), `page.reload()` (`F27c`), 4 in-page `axe.runPartial` calls without `blankPage`/`finishRun` (`F27d`), 4 `legacyMode=true` calls paired with `blankPage` open/close (`F27e`), 4 axe-free Playwright `ariaSnapshot` + `ariaSnapshotJSON` calls (`F27f`), and 4 normal `AxeBuilder` calls with `target-size`/`label-content-name-mismatch`/`nested-interactive` disabled (`F27g`) prior to `Mod+A` malformed XML.

## Firefox × axe クラッシュ調査の打ち切りとスキップ（メンテナ承認）

- **承認の明示:** 本措置は、**メンテナ（人間）による 2026-11-30（Asia/Tokyo）の個別の明示的な承認**に基づく一時的な例外判断であり、AI エージェントが独自に判断したものではありません（`AGENTS.md` §6「失敗テストをスキップして CI を通さない」の個別例外適用）。
- **判断理由:** `DEV-0021`〜`DEV-0025` で `F0`〜`F27` の切り分け診断を実施し、さらに `--repeat-each=10` で再実行した結果、`1380 passed / 40 failed`（失敗は Firefox の下記 2 テスト × `en`/`ja` × 10 回のみ）となり、**毎回同一パターンで再現する非フレーキーかつ決定的な障害**であり、複数回の試行で改善が見られなかったため調査を打ち切りました。
- **検証済みの事実:**
  - 失敗するのは Firefox における `tests/e2e/app.spec.ts` の 2 テスト（`mounts inside ShadowRoot with zero CSP/console/network errors and passes axe across states and dialogs` および `passes axe WCAG 2.2 AA across Light, Dark, and High contrast themes with diagnostics and Search panel`）のみで、Chromium・WebKit では `16/16` 全件が通過しています。
  - 診断（`F16`–`F21` 等）により、通常モード（`runPartialRecursive` + `finishRun`）の `target-size`・`label-content-name-mismatch`・`nested-interactive` でクラッシュする一方、`setLegacyMode(true)`（`F18`）および `axe` を使用しない `app.spec.ts` テスト 3〜8 は Firefox でも通過することを確認しました。
  - `DEBUG=pw:browser` により Firefox 子プロセスの `signal 11 (SIGSEGV)`（Playwright `Page crashed`）を観測しました。
- **`unverified` の事項:** エンジンレベルの根本原因（Firefox / Gecko 側か `axe-core` 側か Playwright 側の起因切り分けを含む）、および実機（Windows / macOS）版 Firefox での挙動は引き続き **`unverified`** です。
- **スキップの範囲:** `tests/e2e/app.spec.ts` における上記 2 テストの **Firefox 実行のみ**（`browserName === 'firefox'` の `test.skip`）。`axe-core` のルール・タグ・アサーションの弱体化や `setLegacyMode(true)` への差し替え、他テスト・Chromium・WebKit への変更は一切行っていません。
- **カバレッジへの影響:** Firefox では CI 上で当該 2 テスト分の `axe` 自動検査が実行されません。一方、Chromium / WebKit における全 `axe` 検査、および Firefox における `axe` を使わない機能テスト 3〜8（と `e2e-spike`）は継続して実行されます。Firefox 上での視覚・アクセシビリティ確認が必要な場合は、下記「Fallback: Manual Maintainer Checklist for Windows Browsers」に基づく実機 Firefox での手動確認で補います。
- **再開条件:** Playwright・`axe-core`・Firefox のいずれかのメジャーまたはマイナーバージョン更新時に、上記 2 テストの `test.skip` を一時解除して再検証し、クラッシュせず通過することを確認でき次第スキップを削除します。
- **削除したもの:** 切り分け用の一時診断スペック `tests/e2e/diag-firefox-axe.spec.ts`、および `.github/workflows/ci.yml` の一時 `env: DEBUG: pw:browser` 設定（`tests/e2e/diag-replace-all.spec.ts` は別件診断のため保持）。

## Fallback: Manual Maintainer Checklist for Windows Browsers

When automated browser execution is unavailable in AI Studio (or before `e2e` CI lands), verify each UI/CSP milestone manually on Windows against `npm run build && npm run preview` (and on the deployed GitHub Pages URL):

1. **Browsers to test on Windows:**
   - **Microsoft Edge / Google Chrome** (Chromium engine)
   - **Mozilla Firefox** (Gecko engine)
   - **WebKit note:** Apple Safari/WebKit is not available natively on Windows; WebKit parity relies on GitHub Actions `ubuntu-latest` Playwright `webkit` (or a macOS device).
2. **CSP & Console Verification (DevTools → Console & Network):**
   - Open `http://127.0.0.1:3000/` (from `npm run preview`, **not** `vite dev`).
   - Confirm zero Content Security Policy violation errors and zero uncaught exceptions in Console.
   - Verify no external network requests occur (`Network` tab shows only `127.0.0.1` / own Pages origin).
3. **Layout, Themes & Interactive Controls:**
   - Confirm title bar, single-row toolbar, split `XML Input` / `Diagnostics` panes, and bottom status bar render with crisp `1px` borders and legible contrast in **Light**, **Dark**, and **High contrast** themes.
   - Test **Load sample**, **Open file...** (with a local `.xml` file, plus a `> 1 MB` file to confirm the size-limit message), and **Check well-formedness** (both valid and malformed XML, verifying diagnostic `<button>` click-to-jump moves caret selection to the reported error).
   - Switch **Language** between English and Japanese and confirm all labels, diagnostics, status bar fields, and `<details>` raw text update cleanly.
4. **Keyboard & Accessibility:**
   - Tab through the skip link, toolbar buttons, selects, editor, diagnostic list buttons, and raw-detail `<details>` disclosures; verify visible focus rings (`2px`) everywhere.
   - Open **About** (`XMLens について`), press `Escape` or **Close**, and confirm focus returns to the **About** toolbar button.
5. **Save & Encoding Manual Verification (M1 Stage 3(b)):**
   - **UTF-8 (with & without BOM):** Save both with and without BOM, reopen the downloaded file in XMLens, and confirm status bar shows `UTF-8` vs `UTF-8 (BOM)` with intact CJK / emoji / `𠮷` characters.
   - **UTF-16LE / UTF-16BE:** Select `UTF-16LE` and `UTF-16BE` in **Save as...**; confirm the BOM checkbox locks checked & disabled, save files with CJK/surrogate-pair content, and verify XMLens reopens them cleanly.
   - **CRLF vs LF:** Open a `CRLF` XML file, open **Save as...**, confirm Line endings defaults to `CRLF`, save, and verify `\r\n` bytes in the output file (e.g., hex viewer or line-ending inspector).
   - **XML declaration rewrite:** Open a `Shift_JIS` (or `UTF-8`) file containing `<?xml version="1.0" encoding="..."?>` plus `<?xml` text inside an element body, switch target encoding, confirm the "Update XML declaration" checkbox appears (checked by default), save, and verify **only** the leading XML declaration changed.
   - **Shift_JIS -> UTF-8 save:** Open a `Shift_JIS` file, click **Save as...**, verify the legacy-encoding UTF-8 recommendation notice is shown, save as `UTF-8`, and reopen cleanly.
   - **ASCII + `encoding="UTF-16"` mismatch:** Open an ASCII/UTF-8 file declaring `encoding="UTF-16"` without BOM; confirm `Auto-detect` fails with the mismatch diagnostic, and switching File encoding to `UTF-8` recovers it.
   - **Blob download & CSP:** Confirm `<a download>` downloads complete in Edge/Chrome and Firefox with **zero** `securitypolicyviolation` or Console CSP errors under `npm run preview`.
   - **Save dialog keyboard flow:** Open **Save as...**, confirm focus lands on the filename input, Tab through all controls, and press `Escape` or **Cancel** to confirm focus returns to the **Save as...** button.
   - **CRLF offset alignment:** Open a `CRLF` XML file containing an error after several lines; click the diagnostic item and confirm the caret jumps accurately to the error location, and clicking **Check well-formedness** yields identical diagnostics.
   - **Format & Indent (`ADR-0012`):** Test **Format** with `2 spaces`, `4 spaces`, and `Tab` on compact XML, verify malformed XML leaves text untouched and displays diagnostics, and observe native `Ctrl+Z` undo behavior after `setRangeText` replacement.
   - **CodeMirror 6 Spike Checklist (`ADR-0005`):** See the dedicated Windows manual verification checklist in `docs/adr/0005-codemirror-and-csp.md` for `spikes/codemirror/`.
