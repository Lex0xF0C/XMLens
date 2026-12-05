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

### Production Build Comparison (`DEV-0027` Baseline vs. Preact + Outline + Stats + Treemap on `main`)

Measured via `npm run build` (`vite v7.3.8`) and Node `zlib.gzipSync(..., { level: 9 })` after `DEV-0034` (preceded by `DEV-0031` at `615,706` B raw / `194,160` B gzip9, `DEV-0032` at `650,989` B raw / `199,017` B gzip9, and `DEV-0033` at `687,752` B raw / `207,858` B gzip9):

| Artifact                              | `DEV-0027` Baseline Raw / Gzip9 | `DEV-0034` (+ Treemap SVG fix) Raw / Gzip9 | Vite Reported Size (`main`)         | Gzip9 Delta vs. `DEV-0027` |
| ------------------------------------- | ------------------------------- | ------------------------------------------ | ----------------------------------- | -------------------------- |
| `dist/index.html`                     | `900` B / `441` B               | `900` B / `442` B                          | `0.90 kB` (`0.44 kB` gzip)          | `+1` B                     |
| `dist/assets/index-*.css`             | `9,541` B / `2,492` B           | `16,873` B / `3,749` B                     | `16.87 kB` (`3.75 kB` gzip)         | `+1,257` B                 |
| `dist/assets/index-*.js`              | `505,072` B / `161,230` B       | `615,225` B / `188,221` B                  | `615.23 kB` (`188.73 kB` Vite gzip) | `+26,991` B                |
| `dist/assets/xmlWorker-*.js`          | `55,210` B / `15,617` B         | `55,210` B / `15,617` B                    | `55.21 kB`                          | `0` B                      |
| **Code/markup total (excl. notices)** | **`570,723` B / `179,780` B**   | **`688,208` B / `208,029` B**              | —                                   | **`+28,249` B**            |
| `dist/THIRD_PARTY_NOTICES.md`         | `26,831` B / `2,034` B          | `30,870` B / `2,226` B                     | —                                   | `+192` B                   |

- Total code/markup gzipped size (`208,029` B; `+171` B gzip9 over `DEV-0033`'s `207,858` B) represents **`~13.2%`** of §7's `1.5 MB` (`1,572,864` B) budget, leaving `~1.30 MiB` (`~1.36 MB` excl. notices) headroom for remaining M2+ views and WASM validators.
- `npm run license:check` (`204` installed packages, `MIT`, `4` pre-existing approved exceptions unchanged), `npm run notices:check` (`22` runtime packages), `scripts/csp-build.test.mjs`, and direct inspection of `dist/index.html` (no `<style>`, `unsafe-inline`, `unsafe-eval`, `nonce-`, or `ws:`) all pass.
- Measurements from `experiment/adr-0015-gzip-measurement` remain **`unverified`**.

## Alternatives

- **Option 2 — Svelte 5 (`svelte` + `@sveltejs/vite-plugin-svelte`):** Rejected because it pulls in 18 direct compiler/bundler dependencies (transitive license/security audit unverified), introduces `.svelte` SFC compiler + `svelte-check` + ESLint plugin complexity, and requires build-time verification that component styles never emit inline `<style>` tags under strict `style-src 'self'`.
- **Option 3 — Plain Strict TypeScript DOM (`main`):** Kept for existing M0/M1 chrome and `xmlEditor.ts`, but not selected for M2+ visualizations because manual DOM diffing becomes brittle for interactive ARIA trees, statistics tables, SVG/treemap controls, and multi-pane inspectors.

## Consequences

- **Positive:** Declarative TSX + fine-grained `@preact/signals` reactivity across `packages/app/src/outline/`, `packages/app/src/stats/`, and `packages/app/src/treemap/` (backed by framework-agnostic DOM-free `@xmlens/viz`) with small cumulative bundle impact (`+28,249` B code/markup gzip9 over `DEV-0027` baseline across Preact + Outline + Statistics + Treemap), zero extra build plugins, strict CSP preservation (`styles.css` classes only), and untouched framework-free `packages/core` / `packages/workers` / `xmlEditor.ts`.
- **Limitations / Unverified Items:**
  - **Outline virtual scrolling (`DEV-0038`):** `OutlinePanel.tsx` keeps exact existing DOM structure for `visibleRows.length <= OUTLINE_VIRTUALIZATION_THRESHOLD` (`500`) and switches to viewport virtualization above `500` rows using pure helpers in `outlineTreeModel.ts` (`computeOutlineVirtualWindow`, `computeScrollTopForOutlineRow`), fixed row height `OUTLINE_ROW_HEIGHT_PX = 28` (`24px` `.outline-toggle` + `2px` vertical padding + `2px` border, uniform across Light/Dark/High-contrast themes via single-line `.outline-qname` ellipsis + combined `qname — namespaceURI` `title` so index offsets remain deterministic on first render without layout thrash), `OUTLINE_VIRTUAL_OVERSCAN = 8`, sibling spacer divs (`.outline-spacer-top` / `.outline-spacer-bottom`) placed outside `<ul role="tree">` inside `.outline-virtual-stage`, and `.is-pinned-outside` absolute positioning so a focused roving-`tabindex` item never drops focus to `<body>` during manual scroll; dynamic spacer heights and pinned `top` offsets are written purely via CSSOM in `useLayoutEffect` (zero HTML `style` attributes or `<style>` injection, preserving `style-src 'self'`). `DEV-0038` bundle size is `699,134` B raw / `211,017` B code/markup gzip9 (`+2,988` B over `DEV-0034`, `+31,237` B over `DEV-0027`, `~13.4%` of §7's `1.5 MB` budget).
  - `DEV-0031` resolved the `DEV-0030` `outline.spec.ts:72` (`label-content-name-mismatch`) and `app.spec.ts:277` (Tab focus order) CI failures, and all CI jobs (`check`, `audit` with `cross-spawn@7.1.2`, and `test:e2e` incl. `tests/e2e/outline.spec.ts` and Chromium/WebKit `wcag22aa` `axe`) passed in GitHub Actions run `46617363490`.
  - `DEV-0032`'s `tests/e2e/stats.spec.ts` (Chromium, Firefox, WebKit + Chromium/WebKit `wcag22aa` `axe`) passed all CI jobs in GitHub Actions run `46757077897` (commit `81403be`), and `DEV-0033`'s updated 4-tab `tests/e2e/stats.spec.ts` passed in the `DEV-0033` CI `e2e` run (`89` passed / `4` approved skips / `6` failed, with all `6` failures occurring at `tests/e2e/treemap.spec.ts:89-90` because Preact `props.js` `SVG_NAMESPACE` emitted camelCase `tabIndex` on `<g>`).
  - `DEV-0034` (`commit fb4c250`) fixed `<g>` to lowercase `tabindex` in `TreemapSvgCanvas` (`packages/app/src/treemap/TreemapPanel.tsx`), added Vitest regression checks covering SVG VNode props and `preview.sampleXml` DOM-order/roving-focus behavior, and passed GitHub Actions CI run `46875896771` (`Success`, `3m31s`), verifying `tests/e2e/treemap.spec.ts` across Chromium, Firefox, and WebKit (`en`/`ja`: keyboard navigation, caret sync, SVG export, invalid XML, and Chromium/WebKit `wcag22aa` `axe`).
  - **Still `unverified`:** `DEV-0038`'s virtual-scroll E2E test in `tests/e2e/outline.spec.ts` (Playwright browsers not installed locally; pending CI `e2e`), screen-reader readout when navigating/pinning virtualized outline items, real-device perceived scroll/rendering performance on large documents, browser `Ctrl+F` find limitation on collapsed/unrendered virtual rows, cross-browser PNG export behavior via `data:image/svg+xml` `<canvas>`, Firefox × `axe` (`DEV-0026` approved skip), real-device IME composition behavior, and `stats.*`/`treemap.*` Japanese translations (`needs-ja-review`).
