# ADR-0017: Spike S5 — Large Document Performance Measurements & Size-Tier Proposal

- **Status:** Proposed
- **Date:** 2026-12-03
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §5.4 / §7 / §8 (Spike S5, M2), `docs/feature-matrix.md` §5, `ADR-0003`, `ADR-0012`, `ADR-0014`, `ADR-0015`

## Context

`docs/IMPLEMENTATION_PLAN.md` §5.4 outlines three conceptual document size tiers:

- `normal` (`< 5 MB`, full features),
- `large` (`5–50 MB`, deferred parsing + virtualized view),
- `huge` (`> 50 MB`, read-only streaming outline),

while §7 sets target budgets (`typing latency < 50 ms` on a `1 MB` document; `5 MB` validation non-blocking on main thread) and §8 (`M2` acceptance) expects tree↔editor sync on a `5 MB` file and streaming statistics on a `20 MB` file.

Currently, `packages/app/src/main.ts` (`MAX_PREVIEW_BYTES = 1024 * 1024`, i.e., `1 MiB`) enforces a single hard `1 MiB` UTF-8 cap across live typing validation, file open/drop, **Format** (`maxOutputChars: MAX_PREVIEW_BYTES` + `enforceFormattedByteLimit`), and cursor XPath lookup, while `@xmlens/workers` enforces fixed timeouts (`DEFAULT_TIMEOUT_MS = 5_000` ms for well-formedness & XPath, `DEFAULT_ANALYSIS_TIMEOUT_MS = 10_000` ms for outline & statistics, `DEFAULT_FORMAT_TIMEOUT_MS = 15_000` ms for formatting). In addition, `OutlinePanel.tsx` (`ADR-0015`) renders all expanded visible `role="treeitem"` rows into the DOM without virtual scrolling.

Per Milestone M2 (`Spike S5`), before changing `MAX_PREVIEW_BYTES` or implementing tiered document handling in `packages/app`, we built a deterministic Node-only benchmark harness (`spikes/large-doc/`) to measure real execution cost and truncation behavior across `@xmlens/core` and `@xmlens/viz`. **No production limits in `packages/app` are changed by this ADR.**

## Benchmark Environment & Methodology (`spikes/large-doc/`)

- **Runtime:** Node.js `v22.23.5`
- **OS / Arch:** `linux` `4.19.0-gvisor` (`x64`)
- **CPU:** `4` vCPUs, `cpuModel: unknown` (`os.cpus()[0].model` and `lscpu` report `unknown` in container)
- **Total Memory:** `12,288` MiB (`12 GiB`)
- **Harness:** `spikes/large-doc/generator.ts`, `spikes/large-doc/benchmark.ts`, `spikes/large-doc/run-benchmark.mjs` (pure `ES2022`, zero DOM globals, zero `Math.random()`, bundled with `esbuild`, timed via `node:perf_hooks` `performance.now()`)
- **Protocol:** `1` warmup run + `5` measured runs per operation, reporting **median (ms)** and output metrics across 3 deterministic XML shapes at `1 / 2 / 5 / 10 MiB`:
  - **(a) `flat`:** Root `<catalog>` containing repeating `<r i="N" k="A"><v>...</v></r>` rows (max depth `3`, ~`64k` elements per MiB).
  - **(b) `medium-depth`:** Root `<tree>` containing deterministic subtrees cycling depth `50..200` (`maxDepth = 201`, ~`73k` elements per MiB).
  - **(c) `realistic-akn-cjk`:** Akoma Ntoso 3.0 structure (`maxDepth = 8`) with Japanese `<num>`, `<heading>`, and mixed-content `<p>` (`<ref>`, `<term>`, `<emph>`) (~`19k` elements per MiB, ~`0.76M` UTF-16 chars per MiB due to 3-byte UTF-8 CJK characters).
- **Commands executed:** `1/2/5 MiB` ran together in one process (`node spikes/large-doc/run-benchmark.mjs --sizes=1,2,5`); because running all 12 rows in one invocation exceeded the tool runner's `360 s` wall-clock timeout, `10 MiB` ran per shape (`--sizes=10 --shapes=flat`, `--sizes=10 --shapes=realistic-akn-cjk`, `--sizes=10 --shapes=medium-depth`). Because `10 MiB` rows executed in fresh Node processes with less accumulated heap/GC pressure than the multi-size `1/2/5 MiB` run, isolated `checkWellFormedness` timings at `10 MiB` (`flat` / `realistic-akn-cjk`) appear lower than `5 MiB` inside the combined run.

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

### B. Engine Execution Medians (`@xmlens/core` & `@xmlens/viz`)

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

1. **`getXPathAtOffset` scales poorly for live cursor tracking (`packages/core/src/xpathAtOffset.ts`):**
   - Each call re-runs `checkWellFormedness(xml)` + `tokenizeXmlForFormat(xml)`, scans the entire token stream without early exit after passing `offset`, and allocates `childCounts: new Map()` + `parseStartTagNamespaces` for every `<openTag>` in the document.
   - At `5 MiB` it takes `0.70–2.45 s`; at `10 MiB medium-depth` it takes `4,639.6 ms`—nearly hitting the `5,000 ms` `DEFAULT_TIMEOUT_MS` worker timeout in `packages/workers/src/client.ts`—making `150 ms`-debounced cursor-move XPath unusable above `1–2 MiB` unless cursor lookup switches to an already-built outline index (`findOutlineNodeAtOffset`) or skips re-validation.
2. **Built-in `500,000` node/element cap truncates dense `10 MiB` files (`outline.ts` & `xmlStats.ts`):**
   - `DEFAULT_MAX_NODES = 500_000` and `DEFAULT_MAX_ELEMENTS = 500_000` both triggered on `10 MiB flat` (`625,180` elements) and `10 MiB medium-depth` (`732,504` elements), whereas `10 MiB realistic-akn-cjk` (`191,457` elements) stayed well below truncation.
   - Furthermore, `buildOutline` runs `checkWellFormedness` followed by a second full-document pass (`tokenizeXmlForFormat`), and `computeXmlStats` at `5,063.5 ms` on `10 MiB medium-depth` uses half of `@xmlens/workers`' `10,000 ms` `DEFAULT_ANALYSIS_TIMEOUT_MS` (not yet chunked/streaming for `20 MB` documents).
3. **`formatXml` output blowup (`packages/core/src/formatter.ts`):**
   - Deep indentation (`medium-depth`) expands character count `~20.7x` (`108.7M` chars at `5 MiB`, `217.4M` chars at `10 MiB`, `6.57 s`). Passing large formatted strings back across `postMessage` and replacing CodeMirror's entire document creates severe memory and UI risk.
4. **Element-count vs. UTF-8 byte-size divergence (`~3.8x`):**
   - At `5 MiB`, `realistic-akn-cjk` has `96,129` elements (`525 ms` WF, `740 ms` outline) whereas `medium-depth` has `366,269` elements (`1,902 ms` WF, `2,315 ms` outline). A byte-only threshold treats both identically despite nearly `4x` parser/DOM work difference.
5. **Non-virtualized `OutlinePanel.tsx` & `buildTreemapLayout` behavior:**
   - Even when `buildOutline` succeeds in `~2 s`, expanding a `64k–315k`-child `<catalog>` in `OutlinePanel.tsx` (`ADR-0015`) would inject up to `315,866` DOM `<div role="treeitem">` nodes until virtual scrolling is implemented.
   - `buildTreemapLayout` is fast (`82–592 ms` once `OutlineNode[]` exists) because it is bounded by `maxTiles = 120` / `maxDepth = 12`, though high fan-out flat/dense shapes (`>= 64k` children) omit all children under `minArea = 400` and render `1` root tile.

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

## Open Decisions (Require Maintainer Input)

1. **Tier threshold boundaries & hybrid trigger:** Prefer **Option A** (`1 MiB` normal -> `1–5 MiB` large -> `> 5 MiB` huge) first while virtual scroll is built, or target **Option B** (`< 5 MiB` + element-count cap)? Should dense `1–5 MiB` documents (`> 100k` or `> 150k` elements) downgrade into **Large** even below `5 MiB`?
2. **`MAX_PREVIEW_BYTES` sequencing:** Keep `MAX_PREVIEW_BYTES = 1 MiB` unchanged until `OutlinePanel` virtual scroll + chunked/tiered gating land in M2?
3. **Cursor XPath in `Large` tier:** Replace per-cursor `getXPathAtOffset` full re-parse with binary lookup over the cached `OutlineNode[]` (`findOutlineNodeAtOffset`) + ancestor chain walk, or switch XPath updates to manual/longer debounce (`>= 1,000 ms`)?
4. **Formatting policy in `Large`/`Huge`:** Disable **Format** (`formatXml`) outright above `Normal`, or permit it up to a bounded output size (`maxOutputChars`) for low-expansion documents (`1.0x–1.3x`)?
5. **`500,000` element cap & worker timeouts:** Keep `DEFAULT_MAX_NODES = DEFAULT_MAX_ELEMENTS = 500_000` as the hard safety boundary in `core` (as seen at `10 MiB flat/medium-depth`), and increase `DEFAULT_TIMEOUT_MS` / `DEFAULT_ANALYSIS_TIMEOUT_MS` (`5s` / `10s`) only for `Large`/`Huge` worker requests?
6. **True chunked streaming for `20 MB` stats (`M2` acceptance):** `computeXmlStats` currently accepts a single `xml: string` and calls `parser.write(xml).close()`. Decide whether M2 streaming reads `Blob`/`File` chunks incrementally (`TextDecoder` `{ stream: true }` + `SaxesParser.write(chunk)`) in the worker so peak memory stays bounded above `10–20 MiB`.

## Unverified (Out of Scope for Node Spike S5)

The following factors were **not** measured by Node-only Spike S5 and remain **`unverified`**:

- **CodeMirror 6 browser rendering & typing latency** (`ShadowRoot`, syntax highlighting, folding, `@codemirror/lint`, line-wrapping) on `1–10 MiB` documents across Chromium, Firefox, and WebKit.
- **Web Worker `postMessage` transfer cost** (UTF-16 structured-clone copying of `5–20 MiB` strings and `500,000`-element `OutlineNode[]` arrays back to the main thread).
- **Non-virtualized `OutlinePanel.tsx` DOM insertion/scroll cost** for tens/hundreds of thousands of visible rows in real browsers.
- **Browser tab peak heap memory & GC pauses** (especially on `108M–217M`-char formatted outputs or multi-worker concurrent execution across Outline + Stats + Treemap + XPath + WF workers).
- **Real desktop/mobile hardware timings** (measurements above reflect only this container's `4`-vCPU `linux 4.19.0-gvisor` environment with `cpuModel: unknown`).
