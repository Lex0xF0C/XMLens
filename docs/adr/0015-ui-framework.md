# ADR-0015: UI Framework for Milestone M2+ (Preact + Signals vs. Svelte vs. Plain TypeScript DOM)

- **Status:** Proposed (updated `DEV-0027` on 2026-11-30 ahead of M2 UI work; no packages installed on `main`)
- **Date:** 2026-11-30

## Context

`docs/IMPLEMENTATION_PLAN.md` §10 #2 and `ADR-0001` deferred selecting a UI framework beyond Milestone M0/M1's plain strict TypeScript DOM (`packages/app/src/main.ts`). M1 workbench editing (CodeMirror 6 `ShadowRoot`, localized CodeMirror UI phrases, stable `untitled:N` document tabs, undoable basic snippets, open/save encoding flows, diagnostics list, and status-bar XPath breadcrumb) and the DOM-free M2 analysis foundation (`computeXmlStats`, `buildOutline`, and `@xmlens/workers` `createAnalysisWorkerClient`) are now implemented in `main` without adding any UI framework dependency.

Before building M2 interactive visualization views (synchronized ARIA tree view with virtualized rendering for 5 MB documents, outline panel, statistics tables, treemap/sunburst with SVG/PNG export, and tiered large-file UI) and M3 Project Explorer, the maintainer must decide whether `packages/app` stays on plain TypeScript DOM or adopts **Preact + `@preact/signals`** or **Svelte**.

Per `AGENTS.md` §4.1.6–7 and §11, **no UI framework npm packages are installed on `main`**. Note also that the AI Studio workspace does not expose git branches (`experiment/adr-0015-gzip-measurement` is not present on disk in this environment), so any measurements from that spike branch remain **`unverified`** in this document until merged/reviewed by the maintainer. All numbers below come solely from `npm view` and `npm run build` on `main` as of `2026-11-30`.

## Verified Baseline & npm Registry Metadata (`2026-11-30`, No Packages Installed)

### Verified `main` Production Baseline (`npm run build`, `DEV-0027`)

| Artifact                              | Raw Bytes (`main`) | Gzip Bytes (`zlib` level 9) | Vite Reported Size (`main`)         | Notes                                     |
| ------------------------------------- | ------------------ | --------------------------- | ----------------------------------- | ----------------------------------------- |
| `dist/index.html`                     | `900` B            | `441` B                     | `0.90 kB` (`0.44 kB` gzip)          | Strict canonical CSP (`ADR-0007`)         |
| `dist/assets/index-*.css`             | `9,541` B          | `2,492` B                   | `9.54 kB` (`2.49 kB` gzip)          | Light / Dark / High-contrast tokens       |
| `dist/assets/index-*.js`              | `505,072` B        | `161,230` B                 | `505.07 kB` (`161.60 kB` Vite gzip) | App shell + CodeMirror 6 + `@xmlens/core` |
| `dist/assets/xmlWorker-*.js`          | `55,210` B         | `15,617` B                  | `55.21 kB`                          | `saxes` + format + XPath + stats/outline  |
| **Code/markup total (excl. notices)** | **`570,723` B**    | **`179,780` B**             | —                                   | **`~11.4%`** of `1.5 MB` (`1,572,864` B)  |
| `dist/THIRD_PARTY_NOTICES.md`         | `26,831` B         | `2,034` B                   | —                                   | Static license notice file                |

_(Note: `dist/THIRD_PARTY_NOTICES.md` is not runtime code; §7's `<= 1.5 MB gzipped JS+WASM` budget leaves `~1.39 MB` gzipped headroom before M2 WASM validators.)_

### Registry Metadata (`npm view`, `2026-11-30`)

| Package                        | Version  | License | Unpacked Size (npm) | Last Publish | Direct Dependencies                                          | Framework Gzip Delta vs. `main`                               |
| ------------------------------ | -------- | ------- | ------------------- | ------------ | ------------------------------------------------------------ | ------------------------------------------------------------- |
| Plain TypeScript DOM (`main`)  | Built-in | `MIT`   | `0` B               | —            | `0`                                                          | `0` B (`179,780` B total code gzip verified)                  |
| `preact`                       | `11.2.0` | `MIT`   | `623,595` B         | `2026-11-06` | `0`                                                          | **`unverified`** (`experiment/adr-0015-gzip-measurement` N/A) |
| `@preact/signals`              | `2.11.4` | `MIT`   | `226,477` B         | `2026-10-27` | `@preact/signals-core@1.14.5` (`269,115` B, `MIT`, `0` deps) | **`unverified`**                                              |
| `svelte`                       | `5.59.2` | `MIT`   | `3,116,202` B       | `2026-11-25` | `15` (compiler/AST/a11y deps)                                | **`unverified`**                                              |
| `@sveltejs/vite-plugin-svelte` | `7.3.2`  | `MIT`   | `144,379` B         | `2026-11-23` | `3` (`obug`, `vitefu`, `deepmerge`)                          | Build-time devDependency (`unverified` full transitive chain) |

## Decision Matrix

| Criterion                                     | Option 1: Preact + `@preact/signals`                                                                                                                                                                    | Option 2: Svelte 5 (`svelte` + Vite plugin)                                                                                                                           | Option 3: Plain Strict TypeScript DOM (`main`)                                                                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **License compliance (`AGENTS.md` §4.1)**     | `MIT` across `preact`, `@preact/signals`, `@preact/signals-core`; tiny dependency graph (`1` transitive edge)                                                                                           | `svelte` and `@sveltejs/vite-plugin-svelte` are `MIT`, but bring `15 + 3` direct deps whose full transitive license/audit chain is **`unverified`**                   | Zero new dependencies; zero license surface expansion                                                                                                                                                            |
| **Runtime gzip delta vs. `main`**             | **`unverified`** (spike branch `experiment/adr-0015-gzip-measurement` not present in this workspace)                                                                                                    | **`unverified`**                                                                                                                                                      | `0` B (`179,780` B gzip verified on `main`)                                                                                                                                                                      |
| **Strict CSP (`style-src 'self'`)**           | Standard TSX + external CSS (`styles.css`), same model as current `main`; zero inline `<style>` tags required                                                                                           | Component `<style>` extraction vs. inline style emission under strict `style-src 'self'` is **`unverified`** in Vite production build + Playwright CSP checks         | Proven CSP-clean in Chromium, Firefox, and WebKit (`scripts/csp-build.test.mjs`, `tests/e2e/`)                                                                                                                   |
| **Build & TypeScript toolchain**              | Vite supports JSX/TSX natively via `tsconfig.json` (`jsx: "react-jsx"`, `jsxImportSource: "preact"`); zero new ESLint parser or custom SFC compiler needed                                              | Requires switching component files to `.svelte`, adding `@sveltejs/vite-plugin-svelte`, `svelte-check`, and ESLint Svelte integration (`unverified` setup complexity) | Already configured and verified (`tsc --noEmit`, ESLint, Prettier, Vitest)                                                                                                                                       |
| **CodeMirror 6 `ShadowRoot` (`ADR-0005`)**    | `packages/app/src/editor/xmlEditor.ts` already isolates `EditorView` inside an imperative wrapper class/interface (`mountXmlEditor`), so Preact mounts once via a `ref` cleanly                         | Similar `ref` / `onMount` wrapper, though testing SFC components outside JSDOM adds extra Playwright/component test harness questions (`unverified`)                  | Imperative integration already implemented (`xmlEditor.ts`) and tested                                                                                                                                           |
| **M2 Virtualized ARIA Tree & M3 Panels**      | **Strong fit:** Fine-grained `@preact/signals` updates avoid full-tree re-renders during `300 ms` typing/cursor sync, and TSX makes declarative ARIA tree attributes and keyboard state straightforward | **Strong runtime reactivity**, at the cost of compiler/SFC migration across `packages/app` and build-tooling churn                                                    | Works cleanly for small panels (M0–M1 tabs/dialogs), but manual `replaceChildren`/DOM diffing becomes error-prone for virtualized 5,000-node ARIA trees, inspector tables, and multi-pane split layouts in M2–M3 |
| **Pure package isolation (`core`/`workers`)** | Preserved (`packages/core` and `packages/workers` remain framework-agnostic TypeScript)                                                                                                                 | Preserved                                                                                                                                                             | Preserved                                                                                                                                                                                                        |

## Recommendation (Provisional)

**Provisional Recommendation: Option 1 — Preact (`11.2.0`) + `@preact/signals` (`2.11.4`)** once the maintainer reviews the exact gzipped bundle delta and Playwright results from `experiment/adr-0015-gzip-measurement`.

Rationale:

1. All interactive M2/M3 views (virtualized ARIA tree with active-element highlight, expandable subtrees, outline/statistics tables, treemap SVG controls, validation scenarios, Project Explorer) benefit substantially from declarative rendering and fine-grained signal updates compared to manual `document.createElement` reconciliation in `main.ts`.
2. `preact` + `@preact/signals` keeps strict TypeScript in `.ts`/`.tsx` files without introducing an SFC compiler, extra language server/typecheck binary (`svelte-check`), or 18 new direct dependencies, and does not disturb `ADR-0005` (`xmlEditor.ts` continues managing CodeMirror 6 in its `ShadowRoot` behind a single host `ref`) or `ADR-0007` (strict `style-src 'self'`).
3. Meanwhile, Option 3 (`Plain TypeScript DOM`) successfully carried M1 through completion (incl. tabs and snippets) and keeps `packages/core` / `packages/workers` M2 foundations 100% UI-agnostic, so the switch in M2 can happen cleanly without touching core/worker logic.

_(Option 1 remains `Proposed`, not `Accepted`, until the maintainer answers the questions below and confirms the spike numbers.)_

## Questions for Maintainer Decision

1. **Spike branch verification (`experiment/adr-0015-gzip-measurement`):** What exact minified + gzipped delta (JS + CSS), `npm run check` / `license:check` output, and cross-browser Playwright E2E result (specifically Chromium + WebKit + Firefox Tests 3–8 CSP checks with strict `style-src 'self'`) did `experiment/adr-0015-gzip-measurement` observe for `preact` + `@preact/signals` vs. plain TypeScript DOM?
2. **Framework decision:** Do you approve adopting **Option 1 (`preact@11.2.0` + `@preact/signals@2.11.4`)** for M2+ views in `packages/app` (adding only `preact`, `@preact/signals`, and `@preact/signals-core`, all MIT, pinned via `package-lock.json` after full `license:check` verification), or do you prefer keeping **Option 3 (Plain TypeScript DOM)** or evaluating **Option 2 (Svelte)**?
3. **Scope of Preact usage in M2:** If Option 1 is approved, do you agree with keeping `packages/app/src/editor/xmlEditor.ts` (`ShadowRoot` + `adoptedStyleSheets` CodeMirror wrapper), `packages/core`, `packages/project`, `packages/viz` layout/SVG math, and `packages/workers` framework-agnostic while migrating only `packages/app` view chrome and M2+ panels to Preact TSX + Signals?
