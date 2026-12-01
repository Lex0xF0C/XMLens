# ADR-0015: UI Framework for Milestone M2+ (Preact + Signals vs. Svelte vs. Plain TypeScript DOM)

- **Status:** Accepted (2026-12-01 — Maintainer decision: Option 1, Preact + `@preact/signals`)
- **Date:** 2026-12-01

## Context

`docs/IMPLEMENTATION_PLAN.md` §10 #2 and `ADR-0001` deferred selecting a UI framework beyond Milestone M0/M1's plain strict TypeScript DOM (`packages/app/src/main.ts`). M1 workbench editing (CodeMirror 6 `ShadowRoot`, localized CodeMirror UI phrases, stable `untitled:N` document tabs, undoable basic snippets, open/save encoding flows, diagnostics list, and status-bar XPath breadcrumb) and the DOM-free M2 analysis foundation (`computeXmlStats`, `buildOutline`, and `@xmlens/workers` `createAnalysisWorkerClient`) are implemented on `main`.

Before building M2 interactive visualization views (synchronized ARIA tree view, outline panel, statistics tables, treemap/sunburst with SVG/PNG export, and tiered large-file UI) and M3 Project Explorer, the maintainer evaluated whether `packages/app` should remain on plain TypeScript DOM or adopt **Preact + `@preact/signals`** or **Svelte**.

Note: the earlier spike branch `experiment/adr-0015-gzip-measurement` is not present on disk in this AI Studio workspace, so numbers attributed to that branch remain **`unverified`**. All measurements recorded below were captured directly on `main` via `npm view`, `npm run check`, and `npm run build`.

## Decision

Adopt **Option 1 — Preact (`11.2.0`) + `@preact/signals` (`2.11.4`)** (`@preact/signals-core@1.14.5`) with exact pinned versions in `packages/app/package.json` (`dependencies`), compiled natively by Vite 7 (`esbuild`) via `tsconfig.json` (`"jsx": "react-jsx"`, `"jsxImportSource": "preact"`) without adding any Vite plugin.

### Adoption Scope

1. **Preact + `@preact/signals` scope:** Restricted to M2+ panels in `packages/app` (starting with `packages/app/src/outline/`). Existing M0/M1 shell chrome (`packages/app/src/main.ts` toolbar, document tabs, dialogs, diagnostics list, status bar) remains plain TypeScript DOM unless migrated later.
2. **Framework-agnostic boundaries:** `packages/core`, `packages/workers`, planned `packages/project`, `packages/viz` layout/SVG math, `packages/app/src/tabsModel.ts`, and `packages/app/src/editor/` (`xmlEditor.ts` / `xmlEditorCore.ts` CodeMirror 6 `ShadowRoot` + `adoptedStyleSheets` wrapper) remain completely free of Preact imports.

## Verified Registry Metadata & Production Bundle Impact

### Registry Metadata (`npm view`, `2026-11-30` / re-verified `2026-12-01`)

| Package                        | Version  | License | Unpacked Size (npm) | Last Publish               | Direct Dependencies                                          |
| ------------------------------ | -------- | ------- | ------------------- | -------------------------- | ------------------------------------------------------------ |
| `preact`                       | `11.2.0` | `MIT`   | `623,595` B         | `2026-11-06T08:21:06.280Z` | `0`                                                          |
| `@preact/signals`              | `2.11.4` | `MIT`   | `226,477` B         | `2026-10-27T09:02:27.016Z` | `@preact/signals-core@1.14.5` (`269,115` B, `MIT`, `0` deps) |
| `svelte` (not selected)        | `5.59.2` | `MIT`   | `3,116,202` B       | `2026-11-25`               | `15` (transitive chain `unverified`)                         |
| `@sveltejs/vite-plugin-svelte` | `7.3.2`  | `MIT`   | `144,379` B         | `2026-11-23`               | `3` (`obug`, `vitefu`, `deepmerge`; `unverified`)            |

### Production Build Comparison (`DEV-0027` Baseline vs. Preact + Outline on `main`)

Measured via `npm run build` (`vite v7.3.8`) and Node `zlib.gzipSync(..., { level: 9 })` after `DEV-0031`:

| Artifact                              | `DEV-0027` Baseline Raw / Gzip9 | Accepted Preact + Outline Raw / Gzip9 | Vite Reported Size (`main`)         | Gzip9 Delta     |
| ------------------------------------- | ------------------------------- | ------------------------------------- | ----------------------------------- | --------------- |
| `dist/index.html`                     | `900` B / `441` B               | `900` B / `441` B                     | `0.90 kB` (`0.44 kB` gzip)          | `0` B           |
| `dist/assets/index-*.css`             | `9,541` B / `2,492` B           | `11,880` B / `2,868` B                | `11.88 kB` (`2.87 kB` gzip)         | `+376` B        |
| `dist/assets/index-*.js`              | `505,072` B / `161,230` B       | `547,716` B / `175,234` B             | `547.72 kB` (`175.63 kB` Vite gzip) | `+14,004` B     |
| `dist/assets/xmlWorker-*.js`          | `55,210` B / `15,617` B         | `55,210` B / `15,617` B               | `55.21 kB`                          | `0` B           |
| **Code/markup total (excl. notices)** | **`570,723` B / `179,780` B**   | **`615,706` B / `194,160` B**         | —                                   | **`+14,380` B** |
| `dist/THIRD_PARTY_NOTICES.md`         | `26,831` B / `2,034` B          | `30,870` B / `2,226` B                | —                                   | `+192` B        |

- Total code/markup gzipped size (`194,160` B) represents **`~12.3%`** of §7's `1.5 MB` (`1,572,864` B) budget, leaving `~1.31 MB` (`~1.38 MB` excl. notices) headroom for M2+ views and WASM validators.
- `npm run license:check` (`204` installed packages, `MIT`, `4` pre-existing approved exceptions unchanged), `npm run notices:check` (`22` runtime packages), `scripts/csp-build.test.mjs`, and direct inspection of `dist/index.html` (no `<style>`, `unsafe-inline`, `unsafe-eval`, `nonce-`, or `ws:`) all pass.
- Measurements from `experiment/adr-0015-gzip-measurement` remain **`unverified`**.

## Alternatives

- **Option 2 — Svelte 5 (`svelte` + `@sveltejs/vite-plugin-svelte`):** Rejected because it pulls in 18 direct compiler/bundler dependencies (transitive license/security audit unverified), introduces `.svelte` SFC compiler + `svelte-check` + ESLint plugin complexity, and requires build-time verification that component styles never emit inline `<style>` tags under strict `style-src 'self'`.
- **Option 3 — Plain Strict TypeScript DOM (`main`):** Kept for existing M0/M1 chrome and `xmlEditor.ts`, but not selected for M2+ visualizations because manual DOM diffing becomes brittle for interactive ARIA trees, statistics tables, SVG/treemap controls, and multi-pane inspectors.

## Consequences

- **Positive:** Declarative TSX + fine-grained `@preact/signals` reactivity in `packages/app/src/outline/` with small bundle impact (`+14,380` B code/markup gzip including the full Outline panel), zero extra build plugins, strict CSP preservation (`styles.css` classes only), and untouched framework-free `packages/core` / `packages/workers` / `xmlEditor.ts`.
- **Limitations / Unverified Items:**
  - The initial M2 Outline panel renders all visible expanded tree rows (`activeVisibleRows` as a flat WAI-ARIA `role="tree"` of direct `role="treeitem"` siblings without nested `role="group"`, `.outline-depth-1`..`12` / `.outline-depth-deep` capped CSS classes) without virtual scrolling; performance on very large documents (`5 MB` / `> 2,000` expanded nodes) requires virtualized rendering later in M2 (`IMPLEMENTATION_PLAN.md` §3.4 & §7).
  - Following `DEV-0030`, CI `e2e` failed on `tests/e2e/outline.spec.ts:72` (`axe` `wcag22aa` serious `label-content-name-mismatch` caused by nested `role="group"` text inside expanded `<li role="treeitem">` elements) and `tests/e2e/app.spec.ts:277` (Tab focus order expecting `.diag-item-btn` directly instead of stepping through `#side-tab-diagnostics` first). Both were addressed in `DEV-0031`; CI `test:e2e` and Chromium/WebKit `wcag22aa` `axe` re-run results, screen-reader ARIA tree readout, and manual real-IME composition verification remain **`unverified`** until CI `e2e` and manual accessibility testing run.
