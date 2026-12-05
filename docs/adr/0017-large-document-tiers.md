# ADR-0017: Spike S5 — Large Document Performance Measurements & Size-Tier Proposal

- **Status:** Accepted and implemented (open decisions 1–6 decided by the maintainer on 2026-12-05; implemented in `DEV-0067`)
- **Date:** 2026-12-03
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §5.4 / §7 / §8 (Spike S5, M2), `docs/feature-matrix.md` §5, `ADR-0003`, `ADR-0012`, `ADR-0014`, `ADR-0015`

## Context

`docs/IMPLEMENTATION_PLAN.md` §5.4 outlines three conceptual document size tiers:

- `normal` (`< 5 MB`, full features),
- `large` (`5–50 MB`, deferred parsing + virtualized view),
- `huge` (`> 50 MB`, read-only streaming outline),

while §7 sets target budgets (`typing latency < 50 ms` on a `1 MB` document; `5 MB` validation non-blocking on main thread) and §8 (`M2` acceptance) expects tree↔editor sync on a `5 MB` file and streaming statistics on a `20 MB` file.

Currently, `packages/app/src/main.ts` (`MAX_PREVIEW_BYTES = 1024 * 1024`, i.e., `1 MiB`) enforces a single hard `1 MiB` UTF-8 cap across live typing validation, file open/drop, **Format** (`maxOutputChars: MAX_PREVIEW_BYTES` + `enforceFormattedByteLimit`), and cursor XPath lookup, while `@xmlens/workers` enforces fixed timeouts (`DEFAULT_TIMEOUT_MS = 5_000` ms for well-formedness & XPath, `DEFAULT_ANALYSIS_TIMEOUT_MS = 10_000` ms for outline & statistics, `DEFAULT_FORMAT_TIMEOUT_MS = 15_000` ms for formatting). Before `DEV-0038`, `OutlinePanel.tsx` (`ADR-0015`) rendered all expanded visible `role="treeitem"` rows into the DOM without virtual scrolling; `DEV-0038` added viewport virtualization above `OUTLINE_VIRTUALIZATION_THRESHOLD = 500` rows.

Per Milestone M2 (`Spike S5`), before changing `MAX_PREVIEW_BYTES` or implementing tiered document handling in `packages/app`, we built a deterministic Node-only benchmark harness (`spikes/large-doc/`) to measure real execution cost and truncation behavior across `@xmlens/core` and `@xmlens/viz`. **No production limits (`MAX_PREVIEW_BYTES = 1 MiB` or `@xmlens/workers` timeouts) are changed by this ADR.** Verified CI history: `DEV-0035` (`commit 9a6aef1`) passed GitHub Actions CI run `47126744256` (`Success`, `6m25s`), `DEV-0036` (`commit abb75c2`, `--isolate` Spike S5 + `@xmlens/core` `getXPathFromOutline`) passed GitHub Actions CI run `47309892119` (`Success`, `4m16s`), and `DEV-0037` (`commit 6dd111c`, cursor XPath fast path in `packages/app`) passed GitHub Actions CI run `47479690903` (`Success`, `3m33s`). Browser-side rendering/transfer/heap timings, live browser cursor XPath latency, and virtualized outline perceived performance remain **`unverified`**.

## Benchmark Environment & Methodology (`spikes/large-doc/`)

- **Runtime:** Node.js `v22.23.5`
- **OS / Arch:** `linux` `4.19.0-gvisor` (`x64`)
- **CPU:** `4` vCPUs, `cpuModel: unknown` (`os.cpus()[0].model` and `lscpu` report `unknown` in container)
- **Total Memory:** `12,288` MiB (`12 GiB`)
- **Harness:** `spikes/large-doc/generator.ts`, `spikes/large-doc/benchmark.ts`, `spikes/large-doc/run-benchmark.mjs` (pure `ES2022`, zero DOM globals, zero `Math.random()`, timed via `node:perf_hooks` `performance.now()`).
  - **Bundler fix (`DEV-0036`):** In `DEV-0035`, `run-benchmark.mjs` imported `esbuild` directly even though `esbuild` was only a transitive dependency (not declared in `package.json`). In `DEV-0036`, `run-benchmark.mjs` was updated to use `build` from `vite` (declared in root `package.json` `devDependencies`) via `build: { ssr }` into a temporary `.spike-dist-<pid>` directory cleaned in `finally`, adding zero new dependencies.
- **Protocol:** `1` warmup run + `5` measured runs per operation, reporting **median (ms)** and output metrics across 3 deterministic XML shapes at `1 / 2 / 5 / 10 MiB`:
  - **(a) `flat`:** Root `<catalog>` containing repeating `<r i="N" k="A"><v>...</v></r>` rows (max depth `3`, ~`64k` elements per MiB).
  - **(b) `medium-depth`:** Root `<tree>` containing deterministic subtrees cycling depth `50..200` (`maxDepth = 201`, ~`73k` elements per MiB).
  - **(c) `realistic-akn-cjk`:** Akoma Ntoso 3.0 structure (`maxDepth = 8`) with Japanese `<num>`, `<heading>`, and mixed-content `<p>` (`<ref>`, `<term>`, `<emph>`) (~`19k` elements per MiB, ~`0.76M` UTF-16 chars per MiB due to 3-byte UTF-8 CJK characters).
- **Non-isolated (`DEV-0035`) vs. Isolated (`DEV-0036`) execution:**
  - `DEV-0035` executed `1/2/5 MiB` together in one process (`--sizes=1,2,5`) and `10 MiB` per shape (`--sizes=10 --shapes=...`) to stay under the tool runner's `360 s` wall-clock cap.
  - `DEV-0036` added `--isolate`, spawning **1 fresh child `node` process per `(shape, size)` row** (`--sizes=1,2`, `--sizes=5`, `--sizes=10 --shapes=flat,realistic-akn-cjk`, `--sizes=10 --shapes=medium-depth`) from a single Vite-built bundle. Under `--isolate`, the `5 MiB` vs. `10 MiB` `checkWellFormedness` and `buildOutline` inversions seen in `DEV-0035` completely disappeared; all measured metrics scale monotonically from `1 -> 2 -> 5 -> 10 MiB`.

## Measured Results (Node.js Median ms)

### A. Document Scale & Structural Counts

| Shape               | Target MiB | UTF-8 Bytes  | UTF-16 Chars | Total Elements | Max Depth |
| ------------------- | ---------- | ------------ | ------------ | -------------- | --------- |
| `flat`              | `1`        | `1,048,576`  | `1,048,576`  | `64,414`       | `3`       |
| `medium-depth`      | `1`        | `1,048,576`  | `1,048,576`  | `73,277`       | `201`     |
| `realistic-akn-cjk` | `1`        | `1,048,576`  | `795,702`    | `19,296`       | `8`       |
| `flat`              | `2`        | `2,097,152`  | `2,097,152`  | `128,158`      | `3`       |
| `medium-depth`      | `2`        | `2,097,152`  | `2,097,152`  | `146,473`      | `201`     |
| `realistic-akn-cjk` | `2`        | `2,097,152`  | `1,592,230`  | `38,520`       | `8`       |
| `flat`              | `5`        | `5,242,880`  | `5,242,880`  | `315,866`      | `3`       |
| `medium-depth`      | `5`        | `5,242,880`  | `5,242,880`  | `366,269`      | `201`     |
| `realistic-akn-cjk` | `5`        | `5,242,880`  | `3,982,640`  | `96,129`       | `8`       |
| `flat`              | `10`       | `10,485,760` | `10,485,760` | `625,180`      | `3`       |
| `medium-depth`      | `10`       | `10,485,760` | `10,485,760` | `732,504`      | `201`     |
| `realistic-akn-cjk` | `10`       | `10,485,760` | `7,975,664`  | `191,457`      | `8`       |

### B. Isolated Process Engine Medians (`DEV-0036`, `--isolate`, 1 Fresh Node Process per Row)

These measurements were captured with `node spikes/large-doc/run-benchmark.mjs --isolate` (bundled with `vite`). `getXPathFromOutline` measures **lookup-only** time against the already-built `OutlineNode[]` array; `buildOutline` construction time is reported separately.

| Shape               | MiB  | `checkWellFormedness` (ms) | `buildOutline` (ms / nodes / trunc) | `computeXmlStats` (ms / elems / trunc) | `getXPathAtOffset` (ms / segs) | `getXPathFromOutline` (ms / segs) | `formatXml` (ms / outChars / ratio) | `buildTreemapLayout` (ms / tiles / omitted) |
| ------------------- | ---- | -------------------------- | ----------------------------------- | -------------------------------------- | ------------------------------ | --------------------------------- | ----------------------------------- | ------------------------------------------- |
| `flat`              | `1`  | `72.3`                     | `236.1` (`64,414`, `false`)         | `381.1` (`64,414`, `false`)            | `349.6` (`3`)                  | **`0.890`** (`3`)                 | `411.2` (`1,370,637`, `1.31x`)      | `57.1` (`1`, `64,413`)                      |
| `medium-depth`      | `1`  | `176.3`                    | `294.9` (`73,277`, `false`)         | `543.8` (`73,277`, `false`)            | `407.1` (`134`)                | **`0.669`** (`134`)               | `647.7` (`21,779,027`, `20.77x`)    | `82.9` (`120`, `71,956`)                    |
| `realistic-akn-cjk` | `1`  | `27.4`                     | `101.7` (`19,296`, `false`)         | `157.1` (`19,296`, `false`)            | `155.1` (`8`)                  | **`0.814`** (`8`)                 | `174.1` (`795,717`, `1x`)           | `16.7` (`1`, `19,293`)                      |
| `flat`              | `2`  | `145.3`                    | `420.6` (`128,158`, `false`)        | `774.2` (`128,158`, `false`)           | `689.0` (`3`)                  | **`1.999`** (`3`)                 | `889.6` (`2,737,933`, `1.31x`)      | `126.7` (`1`, `128,157`)                    |
| `medium-depth`      | `2`  | `378.7`                    | `601.6` (`146,473`, `false`)        | `1,074.3` (`146,473`, `false`)         | `870.7` (`103`)                | **`1.738`** (`103`)               | `1,291.3` (`43,482,203`, `20.73x`)  | `153.3` (`95`, `145,427`)                   |
| `realistic-akn-cjk` | `2`  | `55.1`                     | `158.9` (`38,520`, `false`)         | `317.2` (`38,520`, `false`)            | `284.3` (`8`)                  | **`0.717`** (`8`)                 | `336.8` (`1,592,245`, `1x`)         | `27.2` (`1`, `38,517`)                      |
| `flat`              | `5`  | `345.4`                    | `1,029.3` (`315,866`, `false`)      | `2,101.3` (`315,866`, `false`)         | `1,786.6` (`3`)                | **`5.732`** (`3`)                 | `2,521.7` (`6,822,201`, `1.3x`)     | `325.9` (`1`, `315,865`)                    |
| `medium-depth`      | `5`  | `1,080.7`                  | `1,495.8` (`366,269`, `false`)      | `2,724.5` (`366,269`, `false`)         | `2,200.1` (`198`)              | **`3.945`** (`198`)               | `3,659.5` (`108,677,361`, `20.73x`) | `404.2` (`1`, `366,268`)                    |
| `realistic-akn-cjk` | `5`  | `134.0`                    | `372.1` (`96,129`, `false`)         | `842.0` (`96,129`, `false`)            | `705.9` (`8`)                  | **`1.736`** (`8`)                 | `865.8` (`3,982,655`, `1x`)         | `83.7` (`1`, `96,126`)                      |
| `flat`              | `10` | `923.4`                    | `1,944.8` (`500,000`, **`true`**)   | `3,786.4` (`500,000`, **`true`**)      | `3,522.0` (`3`)                | **`7.336`** (`3`)                 | `4,452.1` (`13,611,651`, `1.3x`)    | `541.5` (`1`, `499,999`)                    |
| `medium-depth`      | `10` | `1,908.0`                  | `2,692.8` (`500,000`, **`true`**)   | `5,234.2` (`500,000`, **`true`**)      | `4,590.7` (`157`)              | **`2.579`** (`157`)               | `6,557.6` (`217,365,243`, `20.73x`) | `529.7` (`1`, `499,999`)                    |
| `realistic-akn-cjk` | `10` | `301.2`                    | `774.7` (`191,457`, `false`)        | `1,632.1` (`191,457`, `false`)         | `1,443.2` (`8`)                | **`4.769`** (`8`)                 | `1,800.2` (`7,975,679`, `1x`)       | `154.1` (`1`, `191,454`)                    |

Observed comparison facts (`DEV-0036`):

- **`5 MiB` vs. `10 MiB` inversion resolved:** Under `--isolate`, `checkWellFormedness` (`flat`: `72.3 -> 145.3 -> 345.4 -> 923.4 ms`; `realistic-akn-cjk`: `27.4 -> 55.1 -> 134.0 -> 301.2 ms`; `medium-depth`: `176.3 -> 378.7 -> 1,080.7 -> 1,908.0 ms`) and `buildOutline` (`flat`: `236.1 -> 420.6 -> 1,029.3 -> 1,944.8 ms`; `realistic-akn-cjk`: `101.7 -> 158.9 -> 372.1 -> 774.7 ms`) increase monotonically across all sizes.
- **`getXPathFromOutline` vs. `getXPathAtOffset`:** When `OutlineNode[]` has already been built by `buildOutline`, `getXPathFromOutline` reduces cursor XPath lookup from **`155.1–4,590.7 ms`** (`getXPathAtOffset`, which re-parses the document on every cursor move) down to **`0.669–7.336 ms`** (`~191x` to `~1,780x` faster across `1–10 MiB`, including `2.579 ms` on `10 MiB medium-depth` and `7.336 ms` on `10 MiB flat` with `250k+` siblings). Note that building `OutlineNode[]` itself still costs `101.7–2,692.8 ms` once per document change (`buildOutline` column); per maintainer approval of Open Decision #3 in `DEV-0037`, `packages/app` now uses `getXPathFromOutline` for cursor XPath when the tab's outline is complete (`kind === 'ok'`), text matches, and IME composition is inactive, falling back to `xpathWorkerClient.getXPathAtOffset` otherwise.
- **`1 MiB` `computeOutlineSourceSignature` cost (`DEV-0038`, `node spikes/large-doc/run-benchmark.mjs --isolate --sizes=1`):** Previous `getXPathFromOutline` timings (`0.669–7.336 ms`) measured **lookup-only** time and excluded `computeOutlineSourceSignature` (`O(n)` UTF-16 dual-hash scan executed synchronously on every fast-path check). Measured in fresh isolated child processes (`Node v22.23.5`): `flat` (`1,048,576` UTF-16 chars) = **`3.921 ms`** (`+1.036 ms` `getXPathFromOutline` = `~4.96 ms` combined vs. `348.1 ms` `getXPathAtOffset`), `medium-depth` (`1,048,576` UTF-16 chars) = **`4.261 ms`** (`+0.753 ms` `getXPathFromOutline` = `~5.01 ms` vs. `436.1 ms` `getXPathAtOffset`), and `realistic-akn-cjk` (`795,702` UTF-16 chars) = **`2.954 ms`** (`+0.660 ms` `getXPathFromOutline` = `~3.61 ms` vs. `144.6 ms` `getXPathAtOffset`).
- **Post-edit timing & cursor-movement behavior:** Because cursor XPath debounce (`XPATH_DEBOUNCE_MS = 150 ms`) fires **before** the outline rebuild pipeline finishes (`INPUT_DEBOUNCE_MS = 300 ms` + `OUTLINE_DEBOUNCE_MS = 100 ms` + worker `buildOutline`) and the cached `OutlineSourceSignature` mismatches the edited text in the meantime, XPath lookups immediately following an edit route through the `xpathWorkerClient.getXPathAtOffset` Worker path; the synchronous fast path primarily accelerates **cursor movement without edits**.
- **`truncated` guard under current `1 MiB` cap:** Under `MAX_PREVIEW_BYTES = 1 MiB` (`1,048,576` UTF-8 bytes), outlines do not normally reach `DEFAULT_MAX_NODES = 500_000` (`1 MiB` shapes above produce `19,296–73,277` nodes, and even minimum `4`-byte `<a/>` tags fit at most `~262,144` nodes in `1 MiB`), so `'truncated'` fallback acts mainly as a defensive invariant unless `MAX_PREVIEW_BYTES` is raised later under Decision #2.

### C. Non-Isolated Baseline Medians (`DEV-0035`, Historical Comparison)

Preserved verbatim from `DEV-0035` (shared-process `--sizes=1,2,5` + per-shape `10 MiB`, prior to `--isolate` and `getXPathFromOutline`):

| Shape               | MiB  | `checkWellFormedness` (ms) | `buildOutline` (ms / nodes / trunc) | `computeXmlStats` (ms / elems / trunc) | `getXPathAtOffset` (ms / segs) | `formatXml` (ms / outChars / ratio) | `buildTreemapLayout` (ms / tiles / omitted) |
| ------------------- | ---- | -------------------------- | ----------------------------------- | -------------------------------------- | ------------------------------ | ----------------------------------- | ------------------------------------------- |
| `flat`              | `1`  | `54.1`                     | `204.0` (`64,414`, `false`)         | `433.4` (`64,414`, `false`)            | `451.0` (`3`)                  | `447.5` (`1,370,637`, `1.31x`)      | `66.4` (`1`, `64,413`)                      |
| `medium-depth`      | `1`  | `473.8`                    | `656.0` (`73,277`, `false`)         | `727.8` (`73,277`, `false`)            | `496.8` (`134`)                | `744.1` (`21,779,027`, `20.77x`)    | `82.1` (`120`, `71,956`)                    |
| `realistic-akn-cjk` | `1`  | `68.2`                     | `111.1` (`19,296`, `false`)         | `222.5` (`19,296`, `false`)            | `196.2` (`8`)                  | `188.7` (`795,717`, `1x`)           | `7.7` (`1`, `19,293`)                       |
| `flat`              | `2`  | `575.9`                    | `796.6` (`128,158`, `false`)        | `1,014.7` (`128,158`, `false`)         | `703.4` (`3`)                  | `948.3` (`2,737,933`, `1.31x`)      | `145.5` (`1`, `128,157`)                    |
| `medium-depth`      | `2`  | `945.6`                    | `1,137.8` (`146,473`, `false`)      | `1,375.1` (`146,473`, `false`)         | `1,123.0` (`103`)              | `1,566.3` (`43,482,203`, `20.73x`)  | `177.4` (`95`, `145,427`)                   |
| `realistic-akn-cjk` | `2`  | `223.9`                    | `344.0` (`38,520`, `false`)         | `319.8` (`38,520`, `false`)            | `274.1` (`8`)                  | `363.6` (`1,592,245`, `1x`)         | `24.8` (`1`, `38,517`)                      |
| `flat`              | `5`  | `1,437.0`                  | `1,948.1` (`315,866`, `false`)      | `2,054.0` (`315,866`, `false`)         | `2,066.5` (`3`)                | `2,565.6` (`6,822,201`, `1.3x`)     | `364.9` (`1`, `315,865`)                    |
| `medium-depth`      | `5`  | `1,902.1`                  | `2,315.0` (`366,269`, `false`)      | `2,753.9` (`366,269`, `false`)         | `2,447.8` (`198`)              | `3,998.5` (`108,677,361`, `20.73x`) | `448.2` (`1`, `366,268`)                    |
| `realistic-akn-cjk` | `5`  | `524.5`                    | `740.1` (`96,129`, `false`)         | `792.5` (`96,129`, `false`)            | `695.6` (`8`)                  | `822.3` (`3,982,655`, `1x`)         | `82.2` (`1`, `96,126`)                      |
| `flat`              | `10` | `447.2`                    | `1,479.2` (`500,000`, **`true`**)   | `3,574.9` (`500,000`, **`true`**)      | `3,112.5` (`3`)                | `4,271.7` (`13,611,651`, `1.3x`)    | `537.3` (`1`, `499,999`)                    |
| `medium-depth`      | `10` | `1,965.6`                  | `2,798.1` (`500,000`, **`true`**)   | `5,063.5` (`500,000`, **`true`**)      | `4,639.6` (`157`)              | `6,565.2` (`217,365,243`, `20.73x`) | `592.3` (`1`, `499,999`)                    |
| `realistic-akn-cjk` | `10` | `193.1`                    | `620.1` (`191,457`, `false`)        | `1,580.4` (`191,457`, `false`)         | `1,388.3` (`8`)                | `1,662.3` (`7,975,679`, `1x`)       | `142.4` (`1`, `191,454`)                    |

Notes on `formatXml`:

- All 12 runs returned `ok: true` with `coreLimitReached: false` (core default `MAX_FORMATTED_CHARS = 256 * 1024 * 1024 = 268,435,456` chars; `10 MiB medium-depth` reached `217,365,243` chars = `81%` of core's safety limit).
- Every `flat` and `medium-depth` size (`1–10 MiB`) already exceeds `packages/app`'s `maxOutputChars: MAX_PREVIEW_BYTES` (`1,048,576`), whereas `realistic-akn-cjk` remains `1.00x` (`+15` chars) because its `<p>` mixed-content nodes preserve whitespace verbatim (`ADR-0012`).

## Bottleneck Analysis (Code-Backed)

1. **`getXPathAtOffset` scales poorly for live cursor tracking (`packages/core/src/xpathAtOffset.ts`), whereas `getXPathFromOutline` eliminates the re-parse bottleneck:**
   - Each `getXPathAtOffset` call re-runs `checkWellFormedness(xml)` + `tokenizeXmlForFormat(xml)`, scans the entire token stream without early exit after passing `offset`, and allocates `childCounts: new Map()` + `parseStartTagNamespaces` for every `<openTag>` in the document.
   - At `5 MiB` it takes `0.71–2.20 s` (isolated); at `10 MiB medium-depth` it takes `4,590.7 ms`—nearly hitting the `5,000 ms` `DEFAULT_TIMEOUT_MS` worker timeout in `packages/workers/src/client.ts`—making `150 ms`-debounced cursor-move XPath unusable above `1–2 MiB`.
   - Switching cursor lookup to the pure `getXPathFromOutline(nodes, offset)` primitive (`packages/core`, added in `DEV-0036` and wired into `packages/app` in `DEV-0037` for non-truncated outlines) runs in **`0.669–7.336 ms`** across `1–10 MiB` once `OutlineNode[]` is cached.
2. **Built-in `500,000` node/element cap truncates dense `10 MiB` files (`outline.ts` & `xmlStats.ts`):**
   - `DEFAULT_MAX_NODES = 500_000` and `DEFAULT_MAX_ELEMENTS = 500_000` both triggered on `10 MiB flat` (`625,180` elements) and `10 MiB medium-depth` (`732,504` elements), whereas `10 MiB realistic-akn-cjk` (`191,457` elements) stayed well below truncation.
   - Furthermore, `buildOutline` runs `checkWellFormedness` followed by a second full-document pass (`tokenizeXmlForFormat`), and `computeXmlStats` at `5,063.5 ms` on `10 MiB medium-depth` uses half of `@xmlens/workers`' `10,000 ms` `DEFAULT_ANALYSIS_TIMEOUT_MS` (not yet chunked/streaming for `20 MB` documents).
3. **`formatXml` output blowup (`packages/core/src/formatter.ts`):**
   - Deep indentation (`medium-depth`) expands character count `~20.7x` (`108.7M` chars at `5 MiB`, `217.4M` chars at `10 MiB`, `6.57 s`). Passing large formatted strings back across `postMessage` and replacing CodeMirror's entire document creates severe memory and UI risk.
4. **Element-count vs. UTF-8 byte-size divergence (`~3.8x`):**
   - At `5 MiB`, `realistic-akn-cjk` has `96,129` elements (`525 ms` WF, `740 ms` outline) whereas `medium-depth` has `366,269` elements (`1,902 ms` WF, `2,315 ms` outline). A byte-only threshold treats both identically despite nearly `4x` parser/DOM work difference.
5. **Virtualized `OutlinePanel.tsx` (`DEV-0038`) & `buildTreemapLayout` behavior:**
   - Before `DEV-0038`, expanding a `64k–315k`-child `<catalog>` in `OutlinePanel.tsx` (`ADR-0015`) would inject up to `315,866` DOM `<li role="treeitem">` nodes. `DEV-0038` added virtual scrolling to `OutlinePanel.tsx` above `OUTLINE_VIRTUALIZATION_THRESHOLD = 500` (`OUTLINE_ROW_HEIGHT_PX = 28`, `OUTLINE_VIRTUAL_OVERSCAN = 8`, CSSOM spacers outside `role="tree"`, `.is-pinned-outside` roving focus pin), bounding rendered DOM `treeitem` elements to the visible viewport + overscan (`<= ~40–60` items) while leaving `buildTreemapLayout` (`maxTiles = 120` / `maxDepth = 12`) fast (`82–592 ms` once `OutlineNode[]` exists; high fan-out flat/dense shapes `>= 64k` children still omit children under `minArea = 400`).

## Proposed Tier Thresholds & Feature Options (No Production Code Change Yet)

Two candidate tier models are presented for maintainer selection before M2 large-file implementation:

### Option A — Conservative Staged Tiers (Lowest Browser Memory Risk; Preserves Current `1 MiB` Full-Feature Baseline Until Virtual Scroll & XPath Optimization)

| Tier       | Proposed Trigger                               | Editor & Well-Formedness                                        | XPath Breadcrumb (`getXPathAtOffset`)                         | Outline (`OutlinePanel`)                                | Statistics (`StatsPanel`)                           | Treemap (`TreemapPanel`)           | `formatXml`                               |
| ---------- | ---------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- | ---------------------------------- | ----------------------------------------- |
| **Normal** | `<= 1 MiB` (or `<= 2 MiB` once virtualized)    | Full CM6 editing + `300 ms` debounced WF check + inline lint    | `150 ms` debounced worker lookup                              | Auto-compute (`100 ms`), full expand                    | Auto-compute when tab active (`100 ms`), top-20/all | Auto-compute when tab active       | Worker `formatXml` (`1 MiB` output guard) |
| **Large**  | `> 1 MiB` to `5 MiB` (or `> 100,000` elements) | CM6 editing with longer debounce (`750–1,000 ms`) or manual Run | **On-demand button / outline index**, not per-cursor re-parse | **Virtual scroll required**; lazy root-only, manual opt | On-demand when tab opened (`maxElements` cap noted) | **Manual "Compute" button** only   | **Disabled** or explicit warn + byte cap  |
| **Huge**   | `> 5 MiB` (up to e.g. `20–50 MiB` cap)         | Read-only / chunked preview (or reject > max browser cap)       | Disabled or outline-only fallback                             | Streaming/truncated summary or disabled                 | Chunked streaming `saxes` (`maxElements` / timeout) | Disabled (`too-large` explanation) | **Disabled**                              |

### Option B — Plan §5.4 Aligned Tiers (Requires Completing Virtual Scroll, XPath-via-Outline/Early-Exit, & Streaming `saxes` First)

- **Normal:** `< 5 MiB` **and** `<= 150,000` elements (covers `1–5 MiB` prose/Akoma Ntoso XML like `realistic-akn-cjk` where WF/outline stay `< 750 ms`, while routing dense `2–5 MiB` `flat`/`medium-depth` files with `128k–366k` elements into **Large**).
- **Large:** `5–20 MiB` (or `> 150,000` elements up to `500,000`): deferred/manual WF check (disable live per-keystroke squiggles), virtualized Outline, manual Stats/Treemap computation with explicit truncation banner, outline-indexed XPath (`findOutlineNodeAtOffset` instead of `getXPathAtOffset` re-parse), and **Format** disabled by default (due to `20x` indentation expansion and string-transfer cost).
- **Huge:** `> 20 MiB` (or `> 50 MiB` per §5.4): read-only view + chunked streaming stats (`saxes.write(chunk)` without retaining full tree/outline) and raised analysis timeout (`>= 30 s`), rejecting or guarding files beyond browser heap budget.

## Alternatives Considered

1. **Keep the `1 MiB` flat cap permanently:** Simplest and safest today, but fails Milestone M2's `5 MB` tree sync and `20 MB` streaming statistics acceptance criteria (`IMPLEMENTATION_PLAN.md` §8 M2).
2. **Raise `MAX_PREVIEW_BYTES` blindly to `5 MiB` without feature gating:** Rejected because `150 ms` `getXPathAtOffset` (`~2.45 s` at `5 MiB medium-depth`), `300 ms` `formatXml` (`~4 s` / `108M` chars), and non-virtualized `OutlinePanel.tsx` DOM insertion (`315k+` nodes) would stall workers, exceed timeouts, or freeze browser tabs.
3. **Pure byte-size threshold without element-count gating:** Rejected as sole gate for Option B because `5 MiB` `flat`/`medium-depth` holds `316k–366k` elements (`~3.8x` slower than `5 MiB realistic-akn-cjk` at `96k` elements).

## Decisions (Maintainer, 2026-12-05)

The maintainer accepted the recommended option for each former open decision. Implemented in `DEV-0067` (see "Implementation notes").

1. **Tier boundaries — Option B:** Normal is `< 5 MiB` and `<= 150,000` elements; Large is `5–20 MiB` or more than `150,000` elements up to `500,000`; Huge is `> 20 MiB`. Both byte size and element count gate the tier.
2. **`MAX_PREVIEW_BYTES`:** stays `1 MiB` until the tier mechanism lands, and is raised together with it (not before).
3. **Cursor XPath fast path:** unchanged (approved and implemented in `DEV-0037`); Large/Huge policy follows decision 1.
4. **Format in Large/Huge:** allowed only up to a bounded output size (`maxOutputChars`) for low-expansion documents (about `1.3x`); disabled when the output would exceed it.
5. **Element cap and timeouts:** keep `DEFAULT_MAX_NODES = DEFAULT_MAX_ELEMENTS = 500_000` as the hard boundary; raise worker timeouts (about `30 s`) only for Large/Huge requests.
6. **`20 MB` statistics:** implement true chunked streaming (`TextDecoder` `{ stream: true }` + `SaxesParser.write(chunk)` in the worker) so peak memory stays bounded.
7. **Huge tier behavior (added):** read-only view plus streaming statistics; reject files above a hard cap (for example `50 MiB`, exact value set at implementation).

## Implementation notes (`DEV-0067`)

- **Policy:** `@xmlens/core` `documentTier.ts` (`classifyDocumentTier`, `classifyDocumentText`, `estimateElementCount`, allocation-free `utf8ByteLengthOfString`). Constants: normal `< 5 MiB` and `<= 150,000` elements, editable up to `20 MiB`, hard cap `50 MiB`. The element count is a cheap `<`-name-start estimate (comments/CDATA can over-count slightly, which only promotes to `large`) and is only computed when it can change the result.
- **Limits replaced:** `MAX_PREVIEW_BYTES` (1 MiB) is gone. `packages/app/src/app/constants.ts` holds `MAX_EDITABLE_BYTES` (20 MiB), `MAX_FILE_BYTES` (50 MiB) and `policyForText`/`policyForTier`.
- **Large:** worker timeout `LARGE_TIER_TIMEOUT_MS = 30 s` for well-formedness, outline, treemap, stats, cursor XPath and Format (`WellFormednessWorkerClient.check` gained `callOptions`); typing debounce `800 ms`; Format output cap `32 MiB` (normal `8 MiB`). Because `ADR-0012` Format output can expand a lot for deep documents, the cap still rejects those with `preview.formatOutputTooLarge` carrying the tier limit.
- **Huge (decision 7):** files `> 20 MiB` (raw size, or decoded size for expanded legacy encodings) and `<= 50 MiB` open in a read-only, empty editor (no text preview: a partial text would make Format/Save/validation/XPath operate on the wrong content). The raw bytes stay in `tab.loadedFileBytes` (`hugeFileBytes` marks the tab), Save/Format/Check/Snippet/XSD/DTD/Schematron buttons are disabled, Outline/Treemap show the size-limit message, and Statistics stream through `computeXmlStatsFromBytes` (`1 MiB` decode chunks, bounded transient memory). Files `> 50 MiB` are refused.
- **Decision 5 follow-up (maintainer, 2026-12-05):** the `500,000`-element cap is lifted for the streaming statistics path only (`computeXmlStatsFromBytes` defaults `maxElements` to unbounded; callers may still set one), because streaming memory does not grow with element count. The whole-string statistics, outline, and treemap keep the cap. Huge files stay without a text preview for now (maintainer-approved); a read-only preview may be revisited later.
- **Streaming parity:** `computeXmlStatsStreaming` produces results identical to `computeXmlStats` (tests split input at arbitrary chunk boundaries); malformed streamed input yields a single `XML_SYNTAX_ERROR` diagnostic with the parser message because the whole-string fallback diagnostics need the full text.
- **Verification:** unit tests (core tiers, streaming parity, worker request, app policy/view model, file loader) and `tests/e2e/large-files.spec.ts` (Large 6 MiB opens and shows statistics, Huge 21 MiB read-only streaming statistics, 51 MiB refusal; `en`/`ja`, axe outside Firefox). Chromium headless shell measured `~2 s` for Large open + stats and `~4 s` for the 21 MiB Huge flow in the CI-like container.

## Unverified (Out of Scope for Node Spike S5)

The following factors were **not** measured by Node-only Spike S5 and remain **`unverified`**:

- **CodeMirror 6 browser rendering & typing latency** (`ShadowRoot`, syntax highlighting, folding, `@codemirror/lint`, line-wrapping) on `1–10 MiB` documents across Chromium, Firefox, and WebKit.
- **Web Worker `postMessage` transfer cost** (UTF-16 structured-clone copying of `5–20 MiB` strings and `500,000`-element `OutlineNode[]` arrays back to the main thread).
- **Virtualized `OutlinePanel.tsx` real-device perceived scroll/render performance, screen-reader readout, and `tests/e2e/outline.spec.ts` virtual-scroll CI verification** (`DEV-0038`; also note built-in browser `Ctrl+F` cannot find unrendered virtual rows).
- **Browser tab peak heap memory & GC pauses** (especially on `108M–217M`-char formatted outputs or multi-worker concurrent execution across Outline + Stats + Treemap + XPath + WF workers).
- **Real desktop/mobile hardware timings & live browser cursor XPath latency** (measurements above reflect only Node.js `v22.23.5` in this `4`-vCPU `linux 4.19.0-gvisor` container with `cpuModel: unknown`; perceived end-to-end cursor XPath latency in Chromium/Firefox/WebKit after `DEV-0037` remains **`unverified`**).

## Browser verification (2026-12-05, `DEV-0089`)

Measured on the production build served by `vite preview` in headless Chromium (container with 4 vCPUs, so absolute numbers are indicative only). Documents are the deterministic `<catalog>` payloads used by `tests/e2e/large-files.spec.ts`.

| Document | Open until "well-formed" | Longest main-thread task while opening | Key press to next frame (median) |
| -------- | ------------------------ | -------------------------------------- | -------------------------------- |
| 1 MiB    | 0.2 s                    | 83 ms                                  | 17 ms (budget: < 50 ms)          |
| 5 MiB    | 0.8 s                    | 436 ms                                 | 33 ms                            |
| 19 MiB   | 2.5 s                    | 1.6 s                                  | 53 ms (max 77 ms)                |

- First load stays far below the 1.5 MB budget: the HTML, entry script, CodeMirror chunk, and CSS total about 316 KB gzipped; the XSD, XSLT, Schematron, and XPath 3.1 engines and their WASM load lazily.
- The e2e suite covers each tier in Chromium: Large (5-20 MiB) with full features, 5 MiB outline/caret sync, Huge (> 20 MiB) read-only with streaming statistics, and refusal above 50 MiB.
- Known limitation: near the 20 MiB edge, opening blocks the main thread for about 1.6 s (document decode and editor load) and typing approaches the 50 ms budget. This is accepted for the Large tier; the Huge tier never loads the editor.
